# Tactical Chess Sandbox & Solver

A zero-backend, client-side web application for experimenting with custom $N \times M$ chess armies, Alpha-Beta bot simulations, point-buy tactical campaign puzzles with step-by-step walkthroughs, and a Web Worker-powered Bot vs. Bot minimum-points solver.

Built with zero runtime dependencies and native ES Modules so it deploys cleanly to **GitHub Pages** as a project site with relative asset paths (`https://eliteduckie.github.io/Custom-Chess-Sandbox-Tactical-Solver/`).

---

## Core Features

1. **Configurable $N \times M$ Board & Custom Armies**
   - Presets for `5×5`, `6×6`, `8×8`, `10×10`, `6×8 Horde`, and `6×6 No-King Skirmish`, plus arbitrary custom dimensions (`4×4` up to `12×12`, including rectangular boards).
   - Full legal move generation for Pawn (double-push on $\ge 6$ rows, en passant, 4-piece promotion), Knight, Bishop, Rook, Queen, and King (including back-rank castling when valid).
   - Adaptive win/draw detection:
     - **Checkmate & Stalemate** when both sides field a King.
     - **King-Capture & Total Elimination Fallback** for custom kingless / asymmetrical armies.
     - **Insufficient Material**, **Threefold Repetition**, **50-Move Rule**, and configurable **Move-Cap Draw** detection.
2. **Adjustable Bot AI & Interactive Playback**
   - Negamax **Minimax with Alpha-Beta Pruning**, iterative deepening, transposition table (64-bit Zobrist hashing), **MVV-LVA** capture ordering, killer & history heuristics, quiescence search, and a parametric $N \times M$ material + positional + endgame mop-up evaluation function.
   - Independent **White** and **Black** depth sliders bounded by **dynamic safe depth caps** based on board area and piece density, plus configurable **time limit (ms)** and **node limit** safeguards.
   - Non-blocking AI Web Worker (`src/worker/ai.worker.js`), Play / Pause, Step Forward / Back, configurable move speed delay, clickable move history, and a live vertical **Evaluation Bar**.
3. **Level-Based Point-Buy Campaign (5 Progressive Levels + Custom Levels)**
   - Exact unit point costs: **King = 0** (free, deployed in starting rows), **Pawn = 1**, **Knight = 3**, **Bishop = 3**, **Rook = 5**, **Queen = 9**.
   - Five handcrafted levels scaling from `5×5` up to `10×10` with generous max budgets and a visual **Recommended Par** marker on the budget bar (win at/under Par for a `★` Star!):
     1. *Skirmish at Dawn* (`5×5`, Par 9 / Max 14 pts)
     2. *Knight's Bastion* (`6×6`, Par 13 / Max 19 pts)
     3. *Twin Towers* (`7×7`, Par 16 / Max 23 pts)
     4. *Royal Citadel* (`8×8`, Par 21 / Max 29 pts)
     5. *Grandmaster Siege* (`10×10`, Par 27 / Max 36 pts)
   - Click or drag-and-drop deployment in the bottom two rows followed by live play against the bot.
   - **Post-Attempt Solution Walkthrough**: reveals the recommended point allocation & placement squares alongside interactive Previous/Next move annotations, SVG move arrows, and centipawn evaluation shifts.
4. **Interactive Minimum-Points Solver Lab (Background Web Worker)**
   - Runs entirely inside `src/worker/solver.worker.js` with cooperative yielding between simulations so the main thread remains responsive and cancellation is instant.
   - Supports **Minimum Points to Win** and **Minimum Points to Stalemate / Draw** targets, live enemy-board editing, **Allowed Piece Pool** toggles (e.g. "No Queens" challenges), formation filters (`balanced`, `spearhead`, `corner-fortress`), and a live **Budget Sweep Ladder**.
   - Offers **Watch Replay**, **Play It Yourself**, **Open in Sandbox**, and **Send to Builder**.
5. **Custom Level Builder & Zero-Backend Sharing**
   - Design custom $N \times M$ puzzles (`4×4`–`12×12`) with smooth sliders for Rows, Columns, Max Budget, Recommended Par, Bot Depth, and Move Cap.
   - Paint or drag enemy pieces onto the board, save to your local library, auto-solve the minimum Par in the Web Worker, and generate `#level=...` URL-hash share links that anyone can open directly on GitHub Pages.

---

## Architecture

```text
├── index.html                  # Zero-build static entrypoint (relative paths only)
├── .nojekyll                   # Serves raw static files on GitHub Pages
├── .github/workflows/pages.yml # Runs unit tests in CI and deploys to GitHub Pages
├── styles/main.css             # Responsive tactical UI theme & board styling
├── src/
│   ├── main.js                 # Mode coordinator, transport bar, worker lifecycle
│   ├── engine/
│   │   ├── constants.js        # Piece encodings, point costs, dynamic safe depth caps
│   │   ├── zobrist.js          # Deterministic 64-bit Zobrist hashing (up to 12×12)
│   │   ├── board.js            # Flat Int8Array board state, presets, serialization
│   │   ├── rules.js            # N×M legal move gen, make/unmake, outcomes, SAN
│   │   ├── eval.js             # Material + parametric N×M PST + endgame mop-up
│   │   ├── search.js           # Negamax Alpha-Beta, TT, MVV-LVA, killers, quiescence
│   │   ├── levels.js           # 5 campaign levels + verified walkthrough generator
│   │   └── solver.js           # Composition/formation generator & iterative solver
│   ├── worker/
│   │   ├── ai.worker.js        # Non-blocking single-move AI worker
│   │   └── solver.worker.js    # Cancellable minimum-points search worker
│   └── ui/
│       ├── pieces.js           # Self-contained inline SVG chess pieces
│       ├── boardView.js        # Dynamic N×M grid, highlights, arrows, promo picker
│       ├── evalBar.js          # Sigmoid-scaled vertical evaluation bar
│       ├── sandboxPanel.js     # Board presets, army editor, AI sliders, telemetry
│       ├── campaignPanel.js    # Levels, point-buy deployment, walkthrough viewer
│       └── solverPanel.js      # Worker controls, live progress, Watch Replay
└── tests/
    ├── test-harness.js         # Zero-dependency Node + Browser test runner
    ├── move-gen.test.js        # N×M move generation, pins, en passant, castling, Zobrist
    ├── win-draw.test.js        # Checkmate, stalemate, king-capture, elimination, caps
    ├── search.test.js          # Mate-in-1/2, quiescence, Alpha-Beta == Minimax, limits
    ├── solver-levels.test.js   # Point costs, solver win/draw, all 5 level walkthroughs
    ├── run-tests.mjs           # CLI test runner (`npm test`)
    └── index.html              # Browser-executable unit test dashboard
```

---

## Depth vs. Branching-Factor Trade-Offs

In adversarial game trees with average branching factor $b$ and search depth $d$:

- Pure **Minimax** explores $O(b^d)$ leaf nodes.
- **Alpha-Beta Pruning** with strong move ordering (Transposition Table PV move → MVV-LVA captures → promotions → killer moves → history heuristic) approaches the theoretical lower bound of $O(b^{d/2})$ — effectively doubling reachable depth for the same node budget.
- However, expanding board dimensions scales $b$ super-linearly because sliding pieces (Queens, Rooks, Bishops) gain longer rays and more squares per piece:

| Board Size | Squares | Typical Midgame $b$ | Pure Minimax ($d=4$) | Ideal Alpha-Beta ($d=4$) | Dynamic Safe Depth Cap |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `5×5` | 25 | ~16–22 | ~1.5×10⁵ | ~400 | **Depth 5** |
| `6×6` | 36 | ~22–30 | ~5.0×10⁵ | ~700 | **Depth 4** |
| `8×8` | 64 | ~32–40 | ~1.8×10⁶ | ~1,300 | **Depth 4** |
| `10×10` | 100 | ~55–75 | ~2.0×10⁷ | ~4,500 | **Depth 3** |

To guarantee a fluid, zero-freeze browser experience across all sizes:
1. **Dynamic Safe Depth Caps** (`getSafeDepthCap`) automatically bound UI depth sliders according to board area and total piece count.
2. **Iterative Deepening + Time & Node Budgets** complete depth 1 first (always guaranteeing a legal move) and abort deeper plies cleanly once either the millisecond deadline or node ceiling is reached.
3. **Dedicated Web Workers** isolate both live AI search and multi-game Minimum-Points Solver sweeps off the main UI thread.

---

## Local Development & Running Tests

Because the app uses pure ES Modules with zero build tooling, any static HTTP server works:

```bash
# Serve locally with Python 3
python -m http.server 8000
# Open http://localhost:8000/ for the app
# Open http://localhost:8000/tests/index.html for the in-browser test suite
```

If Node.js (v18+) is installed, run the full CLI unit test suite with:

```bash
npm test
# or directly:
node tests/run-tests.mjs
```

---

## GitHub Pages Deployment & Portfolio Linking

### Deploying on GitHub Pages
1. Push this repository to `https://github.com/EliteDuckie/Custom-Chess-Sandbox-Tactical-Solver`.
2. In GitHub repository **Settings → Pages**, set **Source** to **GitHub Actions** (the included `.github/workflows/pages.yml` automatically runs `npm test` and deploys the static bundle on every push to `main`).
3. Your live project site will be served at:
   `https://eliteduckie.github.io/Custom-Chess-Sandbox-Tactical-Solver/`

*(All CSS, JS, and Web Worker URLs are relative or resolved via `import.meta.url`, so no `base` path edits are needed even if the repository is renamed.)*

### Linking from a Developer Portfolio
Add a project card linking directly to both the live demo and source code:

```markdown
### [Tactical Chess Sandbox & Solver](https://eliteduckie.github.io/Custom-Chess-Sandbox-Tactical-Solver/)
Zero-backend N×M chess engine with Negamax Alpha-Beta AI, dynamic board-size depth caps, a 5-level Point-Buy campaign with annotated walkthroughs, and a Web Worker Bot vs. Bot Minimum-Points Solver.

- **Live Demo:** https://eliteduckie.github.io/Custom-Chess-Sandbox-Tactical-Solver/
- **Source & Tests:** https://github.com/EliteDuckie/Custom-Chess-Sandbox-Tactical-Solver
- **Stack:** Vanilla ES Modules · Web Workers · Alpha-Beta Search · Zobrist Hashing · SVG UI
```

---

## License

MIT — see [LICENSE](./LICENSE).
