# LinkVault

**A quiet home for your bookmarks.**

Save any link in one tap. LinkVault keeps it tidy and easy to search, so you find it again in seconds instead of digging through browser tabs.

No messy folders. No lost bookmarks bar. No forgotten tabs.

---

## The problem

You save something interesting, close the tab, and three weeks later you cannot find it again. The browser bookmarks bar is a long list of half-named links. Your history is a search engine. Neither tells you what a link actually was.

LinkVault fixes that with one idea: **you save the link, not the mess around it.**

---

## What it does

- **Saves links.** Paste a web address and it is saved. That is the whole action.
- **Fills in the details for you.** Title, description and the website icon are pulled from the page automatically, so a saved link looks recognisable instead of being a bare URL.
- **Groups links into collections.** Make as many as you like, such as Work, Design or Reading. Each collection can have its own icon and colour.
- **Marks favourites.** One click pins the links you use every day to a favourites list.
- **Searches fast.** Type a few letters and matching links appear by title or web address.
- **Shows you an overview.** A dashboard with total links, total collections, favourite count, and your most recent additions.
- **Keeps your vault private.** Every link belongs to your account only.
- **Works in dark and light mode.** It follows your system setting, and you can switch manually at any time.

---

## What people use it for

**Work and projects**
Keep one collection per project or client. When you need to show a colleague a reference, you open the collection instead of searching a chat history.

**Daily tools and documentation**
Star the pages you open every morning. Favourites become a small personal launcher for the links you actually use.

**Learning and research**
Collect tutorials, articles and documentation while studying. Search by title brings the right one back in seconds.

**Reading list**
Save articles to read later into a Reading collection. Sort them to see what is oldest, newest or by title.

**Design and inspiration**
Keep a visual collection of layouts, colour references and example sites. Each saved link also keeps its preview image.

**Recipe, tutorial and how-to hunting**
Save the guide when you find it. Next time you need it, you search for the dish or task instead of the website.

**Shared team knowledge**
Because collections are tidy and searchable, a collection can act as a simple shared list of tools or resources for a small team.

---

## How it works

You paste a link, and LinkVault takes care of the rest in the background.

```mermaid
flowchart LR
    A["You paste a link"] --> B["Link saved instantly"]
    B --> C["LinkVault visits the page"]
    C --> D["Title, description and icon added"]
    D --> E["Link ready in your vault"]

    A:::you
    B:::action
    C:::background
    D:::background
    E:::result

    classDef you fill:#dbeafe,stroke:#3b82f6,stroke-width:2px,color:#1e3a8a
    classDef action fill:#fef3c7,stroke:#f59e0b,stroke-width:2px,color:#78350f
    classDef background fill:#ede9fe,stroke:#8b5cf6,stroke-width:2px,color:#4c1d95
    classDef result fill:#dcfce7,stroke:#22c55e,stroke-width:2px,color:#14532d
```

The important part is that **your link is saved immediately**, even if the extra details take a moment to arrive. A page that cannot be read never blocks your save.

```mermaid
flowchart TB
    S["Save a link"] --> M{"Can the page be read?"}

    M -->|"Yes"| T["Title, description and icon added"]
    T --> READY["Link looks complete"]

    M -->|"No"| RETRY["Try again a few times"]
    RETRY --> STILL["Saved anyway, without details"]
    STILL --> READY

    S:::action
    M:::check
    T:::good
    READY:::result
    RETRY:::warn
    STILL:::warn

    classDef action fill:#fef3c7,stroke:#f59e0b,stroke-width:2px,color:#78350f
    classDef check fill:#ede9fe,stroke:#8b5cf6,stroke-width:2px,color:#4c1d95
    classDef good fill:#dcfce7,stroke:#22c55e,stroke-width:2px,color:#14532d
    classDef result fill:#d1fae5,stroke:#10b981,stroke-width:3px,color:#064e3b
    classDef warn fill:#fee2e2,stroke:#ef4444,stroke-width:2px,color:#7f1d1d
```

### Finding things again

```mermaid
flowchart LR
    Q["What you need"] --> A{"Favourite?"}
    A -->|"Yes"| F["Open favourites"]
    Q --> B{"A specific topic?"}
    B -->|"Yes"| C["Open that collection"]
    Q --> D{"Remember a word?"}
    D -->|"Yes"| S["Search by title or address"]

    Q:::you
    A:::choice
    B:::choice
    D:::choice
    F:::result
    C:::result
    S:::result

    classDef you fill:#dbeafe,stroke:#3b82f6,stroke-width:2px,color:#1e3a8a
    classDef choice fill:#fef3c7,stroke:#f59e0b,stroke-width:2px,color:#78350f
    classDef result fill:#dcfce7,stroke:#22c55e,stroke-width:2px,color:#14532d
```

---

## The two parts

| Part | What it is |
| --- | --- |
| `web` | The website you use in your browser: sign in, save links, organise collections, search. |
| `api` | The backend that stores everything and fills in link details. |

---

## Want the technical details?

This page is the simple version. The full documentation lives in the backend:

- **`api/README.md`** - what the backend does, and how to run it.
- **`api/docs`** - deeper guides on accounts, collections, links, link details, and the dashboard.
