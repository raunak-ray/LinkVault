# 02 — Link Management

All endpoints are protected by `AuthGuard` — they require a valid `Authorization: Bearer <accessToken>` header. The owner is always the caller (`sub` from the token); it never comes from the request body or URL.

Every response is the **mapped** link in camelCase — `{ id, title, url, isFavourite, collection: { id, name }, metadata: { status, description, favicon, ogImage }, createdAt, updatedAt }`. The `user_id` / `collection_id` / `is_favourite` column names never appear. The `metadata` block is filled asynchronously — see the [metadata docs](../metadata/02-extraction-pipeline.md).

## Caching

List (`GET /links`) and single (`GET /links/:id`) endpoints are cached in Redis using a read-through pattern with write-invalidation:

| Endpoint | Cache Key | TTL | Invalidation |
| --- | --- | --- | --- |
| `GET /links` | `link:list:{userId}:p:{page}:l:{limit}:s:{sort}:{filters}` | 5 min | On any link create/update/delete/favourite |
| `GET /links/:id` | `link:{userId}:{linkId}` | 15 min | On that link update/delete/favourite |

Cache invalidation uses prefix deletion for list keys (`link:list:{userId}:*`) and exact key deletion for single items. Cache operations are non-blocking — errors are logged and the request continues.

## Create (`POST /links`)

Payload:

```json
{
  "url": "https://example.com/blog",
  "title": "Example blog",
  "collectionId": "3f2a9c1e-..."
}
```

Only `url` and `collectionId` are required. `title` is optional. Unknown fields are rejected with `400` by the global validation pipe.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant G as AuthGuard
    participant S as LinksService
    participant DB as PostgreSQL
    participant R as Redis (metadata queue)

    C->>G: POST /links + Bearer token
    alt missing / invalid / expired token
        G-->>C: 401 Unauthorized
    else valid
        G-->>S: sub
        S->>DB: BEGIN
        S->>DB: INSERT INTO tbl_links (user_id, collection_id, url, title)
        S->>DB: INSERT INTO tbl_link_metadata (link_id, status: pending)
        S->>DB: COMMIT
        alt collection does not belong to user (composite FK)
            DB-->>S: foreign key violation
            S-->>C: 401 Invalid collection owner
        else
            S->>R: enqueue metadata extraction job (after commit)
            S->>DB: SELECT collection name WHERE id = collectionId AND user_id = sub
            S-->>C: 201 { id, title, url, isFavourite, collection: { id, name }, metadata: { status: "pending", … }, createdAt, updatedAt }
        end
    end
```

**Behavior notes**

- The composite FK `(collection_id, user_id)` guarantees the collection exists **and** belongs to the caller. Passing someone else's `collectionId` fails with `401 Invalid collection owner` via the DB-error mapper — not a generic `400`.
- The response joins the collection name, so the client gets `collection: { id, name }` right after create.
- The link and its `pending` metadata row are written in **one transaction** — a link can never exist without a metadata row. The extraction job is enqueued **after** the commit; if Redis is down at that moment the link still exists with a stuck `pending` metadata row (see the [metadata docs](../metadata/02-extraction-pipeline.md)).

## Get one (`GET /links/:id`)

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant G as AuthGuard
    participant S as LinksService
    participant DB as PostgreSQL

    C->>G: GET /links/:id + Bearer token
    alt missing / invalid / expired token
        G-->>C: 401 Unauthorized
    else valid
        G-->>S: sub
        S->>DB: SELECT link + JOIN collection WHERE link.id = :id AND link.user_id = sub AND collection.user_id = sub
        DB-->>S: link | none
        alt no such link (or belongs to another user)
            S-->>C: 404 Link not found
        else
            S-->>C: 200 { id, title, url, isFavourite, collection: { id, name }, createdAt, updatedAt }
        end
    end
```

**Behavior notes**

- The query filters by **both** id and owner. A link that exists but belongs to another user is indistinguishable from a missing one — both return `404`. This leaks nothing about other users' data.

## Update (`PATCH /links/:id`)

Every field is optional — send only the fields you want to change.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant G as AuthGuard
    participant S as LinksService
    participant DB as PostgreSQL

    C->>G: PATCH /links/:id + Bearer token
    alt missing / invalid / expired token
        G-->>C: 401 Unauthorized
    else valid
        G-->>S: sub
        S->>DB: UPDATE tbl_links SET ..., updated_at = now() WHERE id = :id AND user_id = sub
        DB-->>S: updated link | none
        alt no row updated (missing or owned by another user)
            S-->>C: 404 Link not found
        else no fields provided ({})
            S-->>C: 400 No values to update
        else updated
            S-->>C: 200 { id, title, url, isFavourite, collection: { id, name }, createdAt, updatedAt }
        end
    end
```

**Behavior notes**

- The single update query checks owner, so updating another user's link is impossible — same `404` as the get-by-id case.
- An empty body `{}` is rejected with `400 No values to update` and a warning is logged.
- If `collectionId` is changed, the composite FK is checked again — a collection that is not the caller's fails with `401 Invalid collection owner`.
- If `url` is changed, the metadata row is reset to `pending` and a fresh extraction job is enqueued (see the [metadata docs](../metadata/02-extraction-pipeline.md)).
- `updated_at` is always bumped to `now()`, even if the payload matches the current values.

## Mark favourite (`PATCH /links/:id/favourite`)

A dedicated toggle so the client doesn't have to send the whole link.

```json
{
  "isFavourite": true
}
```

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant G as AuthGuard
    participant S as LinksService
    participant DB as PostgreSQL

    C->>G: PATCH /links/:id/favourite + Bearer token
    alt missing / invalid / expired token
        G-->>C: 401 Unauthorized
    else valid
        G-->>S: sub
        S->>DB: UPDATE tbl_links SET is_favourite = :flag, updated_at = now() WHERE id = :id AND user_id = sub
        DB-->>S: updated link | none
        alt no row updated (missing or owned by another user)
            S-->>C: 404 Link not found
        else
            S-->>C: 200 { id, title, url, isFavourite, collection: { id, name }, createdAt, updatedAt }
        end
    end
```

**Behavior notes**

- Setting the same value twice is a no-op success — the endpoint is idempotent.
- The response mirrors a regular update so the client can refresh its local list item in one round-trip.

## Delete (`DELETE /links/:id`)

Hard delete — the row is removed, there is no soft-delete flag.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant G as AuthGuard
    participant S as LinksService
    participant DB as PostgreSQL

    C->>G: DELETE /links/:id + Bearer token
    alt missing / invalid / expired token
        G-->>C: 401 Unauthorized
    else valid
        G-->>S: sub
        S->>DB: DELETE FROM tbl_links WHERE id = :id AND user_id = sub
        DB-->>S: deleted row | none
        alt no row deleted (missing or owned by another user)
            S-->>C: 404 Link not found
        else
            S-->>C: 200 { success, statusCode, message, data: { id } }
        end
    end
```

**Behavior notes**

- Deleting is **not idempotent**: deleting the same id twice returns `404` the second time. The client is expected to treat that `404` as "already deleted" and refresh its list.
- The response is the standard envelope with `data: { id }` — the id of the removed link, so the client never has to guess what it deleted.
- The `404` message is a fixed string (`Link not found`). The raw id stays in the server log, it is never echoed back to the client.
- Links are not counted on the collection; deleting a link never touches the collection row.

## Request summary

| Method | Route | Success | Errors |
| --- | --- | --- | --- |
| `POST` | `/links` | `201` created link | `400` invalid body, `401` missing/invalid token, `401` `Invalid collection owner` |
| `GET` | `/links` | `200` `{ data, meta }` | `400` invalid `page`/`limit`/`sort`, `401` |
| `GET` | `/links/:id` | `200` link | `401`, `404` |
| `PATCH` | `/links/:id` | `200` updated link | `400` invalid body / empty body, `401`, `404` |
| `PATCH` | `/links/:id/favourite` | `200` updated link | `400` invalid body, `401`, `404` |
| `DELETE` | `/links/:id` | `200` `data: { id }` | `401`, `404` |
