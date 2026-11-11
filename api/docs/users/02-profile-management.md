# 02 — Profile Management

Both endpoints are protected by `AuthGuard` — they require a valid `Authorization: Bearer <accessToken>` header and act on the caller's own account (`sub` from the token). The user's id never comes from the request body.

## Update profile (`PATCH /users/me`)

Payload (only `name` is editable; unknown fields are rejected with `400` by the global validation pipe):

```json
{ "name": "New Name" }
```

`name` must be 1–255 characters.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant G as AuthGuard
    participant U as UsersService
    participant DB as PostgreSQL

    C->>G: PATCH /users/me + Bearer token
    alt missing / invalid / expired token
        G-->>C: 401 Unauthorized
    else valid
        G-->>U: sub
        U->>DB: SELECT user WHERE id = sub AND deleted_at IS NULL
        DB-->>U: user | null
        alt user not found / deleted
            U-->>C: 404 Not Found
        else no editable fields provided ({})
            U-->>C: 400 Bad Request (empty body rejected)
        else valid update
            U->>DB: UPDATE tbl_user SET name WHERE id = sub AND deleted_at IS NULL
            DB-->>U: updated user
            U-->>C: 200 { id, name, email, avatar, createdAt }
        end
    end
```

**Behavior notes**

- The response is the **mapped** user — `password` is never present.
- An empty body `{}` (or only `undefined` fields) is rejected with `400 Bad Request` — the API expects at least one field to update. A warning is logged so an empty `PATCH` is traceable (see [observability](03-observability.md)).
- The update query also filters `deleted_at IS NULL`, so an account deleted concurrently cannot be resurrected mid-request; such a request gets `404`.
- `avatar` is **not** editable — it is auto-generated from the email at registration.

## Delete account (`DELETE /users/me`)

Hard delete — the account row and everything it owns are removed for good. There is no soft-delete flag and no recovery window.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant G as AuthGuard
    participant U as UsersService
    participant DB as PostgreSQL
    participant R as Redis

    C->>G: DELETE /users/me + Bearer token
    alt missing / invalid / expired token
        G-->>C: 401 Unauthorized
    else valid
        G-->>U: sub
        U->>DB: SELECT user WHERE id = sub AND deleted_at IS NULL
        DB-->>U: user | null
        alt user not found / already deleted
            U-->>C: 200 { success, statusCode, message, data: { deletedLinks: 0, deletedCollections: 0 } } (idempotent)
        else user active
            U->>DB: BEGIN
            U->>DB: DELETE FROM tbl_links WHERE user_id = sub
            Note over DB: tbl_link_metadata cascades from tbl_links
            U->>DB: DELETE FROM tbl_collection WHERE user_id = sub
            U->>DB: DELETE FROM tbl_refresh_token WHERE user_id = sub
            U->>DB: DELETE FROM tbl_user WHERE id = sub
            U->>DB: COMMIT
            U->>R: invalidate link/collection/dashboard cache for the user
            U-->>C: 200 { success, statusCode, message, data: { deletedLinks, deletedCollections } }
        end
    end
```

**Behavior notes**

- **Idempotent by design**: deleting an already-deleted (or unknown) account still succeeds — a double-click or a stale token from a deleted account cannot cause an error. The response is `200` either way; a warning is logged server-side when nothing was actually deleted.
- **The order inside the transaction is load-bearing**: `tbl_links` references `tbl_collection` (`ON DELETE no action`) and both reference `tbl_user` (`ON DELETE no action`), so links have to go first, then collections, then the user row. `tbl_link_metadata` cascades from `tbl_links` and `tbl_refresh_token` cascades from `tbl_user`.
- **Everything the account owned is really gone**: links, saved metadata, collections and refresh sessions. The response reports how many links and collections were removed.
- **The email is freed for re-registration**: the user row is deleted, so the unique `tbl_user.email` constraint no longer holds the address. This is why the delete is a hard delete rather than a `deleted_at` flag.
- **Access dies immediately**: with the row gone, `/auth/me` answers `404` and every link/collection route answers with an empty result — there is no access-token grace period any more.
- **The cached entries are dropped**: the user's link, collection and dashboard cache entries are invalidated in the same request, so a later account that reuses the address never sees the previous owner's data.
- **There is no way to restore a deleted account** from the API — restore is an out-of-band database operation only.
