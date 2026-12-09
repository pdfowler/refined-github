# Enhanced GitHub

Enhanced GitHub is a browser extension that clarifies CODEOWNERS approval requirements on GitHub pull requests.

The sidebar leads with the minimum approval combinations, then keeps each matched owner group visible. Expand a group to see its matching CODEOWNERS pattern; expand again to see the individual changed files. It calculates CODEOWNERS coverage only. GitHub's merge box remains authoritative for all merge requirements.

## Feature

- [](# "codeowners-reviewers") Shows minimum approval combinations and the matched CODEOWNERS patterns for changed files. ![CODEOWNERS approval details in three disclosure states](media/codeowners-reviewers.png)

## Development install

1. Run `npm ci` and `npm run build`.
2. In Chromium, open `chrome://extensions`, enable Developer mode, and load the `distribution` directory as an unpacked extension.
3. For Safari, run `npm run build` and open the Safari Xcode project at `safari/Refined GitHub.xcodeproj`.

The source is adapted from [Refined GitHub](https://github.com/refined-github/refined-github) and retains its MIT license and attribution.

## Roadmap considerations

- Revisit token support before adding API-backed features: determine whether fine-grained personal access tokens can meet the required permissions and repository coverage.
