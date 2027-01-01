# Agent instructions

Rules for working on Gamelog. The workflow itself is in [`docs/development.md`](docs/development.md) and the API in [`docs/api.md`](docs/api.md).

## English only

Everything in the repository is written in English: code, comments, log and error messages, UI copy, documentation, configuration comments, commit messages, branch names and pull requests. This holds even when you are asked for a change in another language.

## Writing

Every text must be correct, natural English that its reader understands on first reading. This includes UI copy, console and log messages, API errors, documentation, code comments, commits, issues and pull requests.

Texts must also be true. When a change affects how something works, search the documentation, the user guide and the comments for texts that describe it, and update them in the same pull request.

If a change adds or rewrites text for users or for visitors to the repository, have a separate agent review it once, when the change is finished and before you show it to the maintainer. Include the new comments and the text of the pull request in the same review. A change that only adds comments does not need a review. Issues are also reviewed once, before they are published.

Tell the agent to follow [`docs/text-review.md`](docs/text-review.md). Also tell it who reads each text, but not what you meant to say. Give it code comments inside their source files, and every other text without its code.

Check each correction against the code before you apply it, and compare what the reviewer understood with what the code does. Do not send the corrected texts for another review. When you tell the maintainer about the change, list the new texts that users can see.

Do not rewrite an existing text only to improve its style: a true text can become false.

## Structure

Monorepo with two independently deployable units:

- `backend/`: Go REST API, serving `/api/*` only. It never serves static files.
- `frontend/`: React + TypeScript + Vite, built as a static bundle.

The frontend always calls relative `/api/...` paths: the Vite dev server proxies them in development, and in production both are served from the same origin. Do not add CORS middleware or per-environment base URLs.

## Conventions

- **Mobile-first.** Every view is designed for a small screen first and scaled up with Tailwind breakpoints, not patched for mobile afterwards.
- **Go**: standard library plus chi. No global state: configuration is passed explicitly. Keep `gofmt`, `go vet` and `go test ./...` clean, and run them inside `nix develop`, since a system Go of another version disagrees with the pinned one. `./dev check` runs all the checks together inside `nix develop`, including those for the frontend and the documentation.
- Never commit a `go.mod` `go` directive higher than the Go version pinned in `flake.nix`, or the dev shell silently downloads a different toolchain.
- **Frontend**: server state goes through TanStack Query, not `useEffect` + `fetch`. Styling through Tailwind utilities.
- **Components**: before creating one, look in `frontend/src/components/` for one that fits. If one almost fits, extend it instead of making a similar copy.
- **Prose** (comments, docs, commits): no em dashes. Use commas, colons or parentheses instead.

## Branches and pull requests

- One branch per change, merged into `main` through a squash-merged pull request. Never commit to `main` directly.
- Pull request titles follow [Conventional Commits](https://www.conventionalcommits.org) (`feat(stats): ...`, `fix: ...`): the title is the commit that lands on `main`, and `cliff.toml` builds the release notes from it. Scopes and what counts as breaking are described in `docs/development.md`.
- Never push a version tag without the maintainer's approval, because it publishes the `latest` image. [Before a release](docs/development.md#before-a-release) lists the steps that come first.

### Final review

A change built step by step leaves things behind. Once its result is settled, and before opening the pull request, read the whole change against `main`, not only the last edits:

1. Delete what is no longer used: discarded variants, prototype controls, functions, styles, dependencies, and texts or comments about an earlier idea.
2. Simplify what grew complicated on the way. The question is: knowing the result, would it be written like this today?
3. Stay within the change. Propose anything else as an issue.
4. Run `./dev check` and try the change again. If something visible is different, show it to the maintainer again.
5. Tell the maintainer in a few lines what was removed or simplified, or that there was nothing to remove.
