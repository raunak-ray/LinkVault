# 01 — Architecture Overview

## Components

```mermaid
flowchart TB
    subgraph Client
        Browser[Browser]
    end

    subgraph API[NestJS API]
        Ctrl[UsersController<br/>/users/*]
        UsersSvc[UsersService]
        Guard[AuthGuard<br/>from AuthModule]
        RefSvc[RefreshTokenService<br/>from AuthModule]
        Throttle[ThrottlerGuard<br/>global rate limit]
    end

    subgraph Storage[PostgreSQL]
        Users[(tbl_user)]
        Sessions[(tbl_refresh_token)]
    end

    Browser -->|Bearer token| Throttle
    Throttle --> Guard
    Guard --> Ctrl
    Ctrl --> UsersSvc
    UsersSvc --> Users
    UsersSvc -->|revoke all on delete| RefSvc --> Sessions
```

| Component | Responsibility |
| --- | --- |
| `UsersController` | HTTP layer for `/users/*`; applies `AuthGuard` to every route |
| `UsersService` | DB access for `tbl_user`; owns profile update and account deletion; strips password from every response |
| `AuthGuard` | Reused from the auth module — validates the `Bearer` access token (see [auth overview](../auth/01-overview.md)) |
| `RefreshTokenService` | Reused from the auth module — revokes all sessions when an account is deleted |

> **Module wiring note:** `UsersService` is provided in both `AuthModule` (for login/register) and `UsersModule` (for profile routes). Both instances are stateless and share the same global `DbProvider`, so this dual registration is safe — it exists to avoid a circular `AuthModule ↔ UsersModule` dependency.

## Data model

```mermaid
erDiagram
    USER ||--o{ REFRESH_TOKEN : "owns"
    USER {
        uuid id PK
        varchar name
        varchar email "unique"
        varchar password "bcrypt hash"
        varchar avatar "dicebear URL, auto-generated"
        timestamp created_at
        timestamp deleted_at "null = active"
    }
    REFRESH_TOKEN {
        uuid id PK "= JWT jti"
        uuid user_id FK "ON DELETE CASCADE"
        varchar token_hash "bcrypt hash of refresh token"
        timestamp expires_at
        timestamp revoked_at "null = active"
        timestamp created_at
    }
```

## Endpoints

| Method | Route | Auth | Description |
| --- | --- | --- | --- |
| `PATCH` | `/users/me` | Bearer token | Update own profile (currently only `name`) |
| `DELETE` | `/users/me` | Bearer token | Delete own account and everything it owns |

## Default collection

`UsersService.create` (used by registration) runs **one transaction**: it inserts the user and a default collection named **General** (icon `Layers`, color `#6366F1`). If either insert fails, both are rolled back — a user without a default collection cannot exist. The default values live in `src/collections/constants/index.ts`; full details in the [collections docs](../collections/README.md).

## Account-delete invariants

- A deleted account is **physically removed** — the user row, its links, its collections, its saved metadata and its refresh sessions all go in one transaction. The order matters: links → collections → user row, because the foreign keys are `ON DELETE no action`.
- The email of a deleted account is **reusable** — the row is gone, so the unique `tbl_user.email` constraint no longer holds the address.
- Access dies **immediately**: there is no access-token grace period, because there is no row left to authorize against.
- The user's cached link/collection/dashboard entries are invalidated in the same request, so a later account that reuses the address never sees the previous owner's data.
- The `deleted_at` column is retained on `tbl_user` but is no longer written. Every user read (`findByEmail`, `findById`, `findByEmailWithPassword`) still filters `deleted_at IS NULL` so a legacy soft-deleted row stays invisible.

## Environment variables

None specific to this module. The avatar URL is a hardcoded constant (`https://api.dicebear.com/10.x/avataaars/svg?seed=<email>` in `src/auth/constants/index.ts`) — change it there if the avatar provider changes.