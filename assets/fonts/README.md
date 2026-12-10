# Bundled fonts

Used by the creative engine's renderer (`src/server/creative/render/fonts.ts`), so designs
render the same on every server. All are from the google/fonts repository and licensed under the
SIL Open Font License 1.1; each folder holds its `OFL.txt`. Downloaded 8 Dec 2026.

| Folder | Family | Files | Scripts |
|---|---|---|---|
| `poppins` | Poppins | Regular, Medium, SemiBold, Bold, ExtraBold | Latin, Devanagari |
| `inter` | Inter | variable (weight, optical size) | Latin |
| `montserrat` | Montserrat | variable (weight) | Latin |
| `playfairdisplay` | Playfair Display | variable (weight) | Latin |
| `notosansdevanagari` | Noto Sans Devanagari | variable (weight, width) | Devanagari |
| `mukta` | Mukta | Regular, Medium, SemiBold, Bold, ExtraBold | Devanagari, Latin |
| `hind` | Hind | Regular, Medium, SemiBold, Bold | Devanagari, Latin |
| `tirodevanagarimarathi` | Tiro Devanagari Marathi | Regular | Devanagari (Marathi forms), Latin |
| `tirodevanagarihindi` | Tiro Devanagari Hindi | Regular | Devanagari (Hindi forms), Latin |

Deploying: keep this folder next to the app (the server reads `<cwd>/assets/fonts`), or point
`FONTS_DIR` at a copy.
