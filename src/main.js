/**
 * Tactical Chess Sandbox & Solver — Main Application Controller
 * Coordinates the shared Board Stage (BoardView, EvalBar, Playback Transport),
 * Background Web Workers (AI search & Min-Points Solver), URL-hash Level Sharing,
 * and the four UI Modes (Sandbox, Point-Buy Campaign, Min-Points Solver, Level Builder).
 */

import {
  WHITE,
  BLACK,
  EMPTY,
  PAWN,
  KNIGHT,
  BISHOP,
  ROOK,
  QUEEN,
  KING,
  POINT_COSTS,
  makePiece,
  pieceColor,
  pieceType,
  getSafeDepthCap,
} from './engine/constants.js';
import {
  createPresetState,
  createEmptyState,
  buildCustomSizedState,
  createStateFromPieces,
  cloneState,
  refreshStateMetadata,
  serializeState,
  deserializeState,
  countPieces,
  listArmyPieces,
} from './engine/board.js';
import {
  generateLegalMoves,
  applyMove,
  getGameOutcome,
  formatMoveSAN,
  isStandardKingMode,
  isKingInCheck,
} from './engine/rules.js';
import { evaluatePosition } from './engine/eval.js';
import { searchBestMove } from './engine/search.js';
import {
  CAMPAIGN_LEVELS,
  getLevelById,
  getLevelDeploymentRows,
  isSquareInDeploymentZone,
  createLevelDeploymentState,
  createLevelSolutionStartState,
  buildLevelWalkthrough,
} from './engine/levels.js';
import { extractEnemyTemplate } from './engine/solver.js';
import {
  BUILDER_TEMPLATES,
  normalizeCustomLevel,
  decodeCustomLevel,
  buildShareUrl,
  loadSavedCustomLevels,
  saveCustomLevelToStorage,
  deleteCustomLevelFromStorage,
} from './engine/customLevels.js';

import { initTooltips } from './ui/tooltips.js';
import { BoardView } from './ui/boardView.js';
import { EvalBar } from './ui/evalBar.js';
import { SandboxPanel } from './ui/sandboxPanel.js';
import { CampaignPanel } from './ui/campaignPanel.js';
import { SolverPanel } from './ui/solverPanel.js';
import { BuilderPanel } from './ui/builderPanel.js';

const STORAGE_CLEARED_KEY = 'tcss_cleared_levels_v1';
const STORAGE_STARS_KEY = 'tcss_par_stars_v1';

function loadSet(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
}

function saveSet(key, set) {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch {
    // Ignore storage quota or private mode restrictions
  }
}

class TacticalChessApp {
  constructor() {
    this.mode = 'sandbox'; // 'sandbox' | 'campaign' | 'solver' | 'builder'
    this.flipped = false;
    this.speedDelayMs = 450;

    // Background Web Workers
    this.aiWorker = null;
    this.aiPendingReqId = 0;
    this.aiResolveMap = new Map();
    this.aiBusy = false;

    this.solverWorker = null;
    this.playTimer = null;

    // Saved Community / Custom Levels
    this.savedCustomLevels = loadSavedCustomLevels();

    // Mode 1: Sandbox state
    const initialSandbox = createPresetState('6x6-tactical');
    const initCap = getSafeDepthCap(initialSandbox.rows, initialSandbox.cols, 24);
    this.sandbox = {
      presetId: '6x6-tactical',
      history: [
        {
          state: initialSandbox,
          move: null,
          san: '',
          score: evaluatePosition(initialSandbox),
          mateIn: null,
        },
      ],
      historyIndex: 0,
      editMode: false,
      editorColor: WHITE,
      editorTool: QUEEN,
      whiteController: 'human',
      blackController: 'bot',
      whiteDepth: initCap.defaultDepth,
      blackDepth: initCap.defaultDepth,
      timeLimitMs: initCap.defaultTimeMs,
      nodeLimit: initCap.defaultNodeLimit,
      telemetry: null,
      selectedSq: -1,
      legalMovesForSelected: [],
      isPlaying: false,
    };

    // Mode 2: Point-Buy Campaign state
    const firstLevel = CAMPAIGN_LEVELS[0];
    this.campaign = {
      level: firstLevel,
      clearedLevels: loadSet(STORAGE_CLEARED_KEY),
      parStars: loadSet(STORAGE_STARS_KEY),
      unlockedLevels: new Set(),
      phase: 'deploy', // 'deploy' | 'play' | 'finished' | 'walkthrough'
      deployState: createLevelDeploymentState(firstLevel),
      selectedBuyTool: KING,
      deployedCost: 0,
      history: [],
      historyIndex: 0,
      selectedSq: -1,
      legalMovesForSelected: [],
      lastOutcome: null,
      walkthrough: null,
      walkthroughStep: 0,
      walkthroughPlaying: false,
      sharedBanner: null,
    };

    // Mode 3: Minimum-Points Solver Lab state
    this.solver = {
      scenarioId: firstLevel.id,
      customBoardOverride: null, // edited board override (both White custom units & Black enemy)
      editBoardMode: false,
      editColor: WHITE,
      editTool: KING,
      keepPinnedWhite: true,
      target: 'win', // 'win' | 'draw'
      allowWinForDraw: false,
      startBudget: 1,
      maxBudget: 14,
      maxSimulations: 55,
      depth: 2,
      maxPlies: 60,
      includeKing: true,
      allowedPieces: [QUEEN, ROOK, BISHOP, KNIGHT, PAWN],
      allowedStyles: ['balanced', 'spearhead', 'corner-fortress'],
      running: false,
      progress: null,
      result: null,
      replayActive: false,
      replayHistory: [],
      replayIndex: 0,
      replayPlaying: false,
    };

    // Mode 4: Custom Level Builder state
    const initTpl = normalizeCustomLevel(BUILDER_TEMPLATES.ambush.level);
    this.builder = {
      draft: {
        id: null,
        title: initTpl.title,
        tacticalBrief: initTpl.tacticalBrief,
        rows: initTpl.rows,
        cols: initTpl.cols,
        budget: initTpl.budget,
        recommendedPoints: initTpl.recommendedPoints,
        botDepth: initTpl.botDepth,
        maxPlies: initTpl.maxPlies,
      },
      state: createLevelDeploymentState(initTpl),
      tool: ROOK,
      shareFeedback: '',
      importError: '',
    };

    initTooltips();
    this._initWorkers();
    this._mountDOM();
    this._checkUrlHashLevel();
    window.addEventListener('hashchange', () => this._checkUrlHashLevel());
    this._renderAll();
  }

  _checkUrlHashLevel() {
    if (typeof window === 'undefined' || !window.location.hash) return;
    if (!window.location.hash.includes('level=')) return;
    const decoded = decodeCustomLevel(window.location.hash);
    if (!decoded) return;
    this.savedCustomLevels = saveCustomLevelToStorage(decoded);
    this._campaignLoadLevelObject(decoded, `Loaded shared custom level "${decoded.title}"!`);
    this._switchMode('campaign');
  }

  _initWorkers() {
    if (typeof Worker === 'undefined') return;
    try {
      this.aiWorker = new Worker(new URL('./worker/ai.worker.js', import.meta.url), {
        type: 'module',
      });
      this.aiWorker.onmessage = (e) => {
        const { type, requestId, payload } = e.data || {};
        const pending = this.aiResolveMap.get(requestId);
        if (!pending) return;
        this.aiResolveMap.delete(requestId);
        if (type === 'MOVE_RESULT') pending.resolve(payload);
        else pending.reject(new Error(payload?.message || 'AI Worker Error'));
      };
      this.aiWorker.onerror = () => {
        this.aiWorker = null;
      };
    } catch {
      this.aiWorker = null;
    }

    try {
      this.solverWorker = new Worker(new URL('./worker/solver.worker.js', import.meta.url), {
        type: 'module',
      });
      this.solverWorker.onmessage = (e) => this._handleSolverWorkerMessage(e.data);
      this.solverWorker.onerror = (err) => {
        this.solver.running = false;
        this.solver.progress = {
          currentBudget: 0,
          maxBudget: this.solver.maxBudget,
          simulationsRun: 0,
          maxSimulations: this.solver.maxSimulations,
          currentComposition: 'Worker Error',
          style: '-',
          lastOutcome: err.message || 'Failed to execute worker',
          elapsedMs: 0,
          testedBudgets: [],
        };
        this._renderAll();
      };
    } catch {
      this.solverWorker = null;
    }
  }

  _computeAIMoveAsync(state, opts) {
    const reqId = ++this.aiPendingReqId;
    this.aiBusy = true;
    this._updateHeaderStatus();

    const finish = () => {
      if (this.aiPendingReqId === reqId) {
        this.aiBusy = false;
        this._updateHeaderStatus();
      }
    };

    if (this.aiWorker) {
      return new Promise((resolve, reject) => {
        this.aiResolveMap.set(requestIdToKey(reqId), {
          resolve: (res) => {
            finish();
            resolve({ reqId, res });
          },
          reject: (err) => {
            finish();
            reject(err);
          },
        });
        this.aiWorker.postMessage({
          type: 'COMPUTE_MOVE',
          requestId: reqId,
          payload: {
            state: serializeState(state),
            depth: opts.depth,
            timeLimitMs: opts.timeLimitMs,
            nodeLimit: opts.nodeLimit,
          },
        });
      });
    }

    return new Promise((resolve) => {
      setTimeout(() => {
        const res = searchBestMove(state, opts);
        finish();
        resolve({ reqId, res });
      }, 15);
    });
  }

  _invalidatePendingAI() {
    this.aiPendingReqId++;
    this.aiBusy = false;
    this._updateHeaderStatus();
  }

  _clearTimers() {
    if (this.playTimer !== null) {
      clearTimeout(this.playTimer);
      this.playTimer = null;
    }
  }

  _mountDOM() {
    this.els = {
      tabs: document.querySelectorAll('.mode-tab'),
      statusDot: document.getElementById('header-status-dot'),
      statusText: document.getElementById('header-status-text'),
      stageTitle: document.getElementById('stage-title'),
      stageDimBadge: document.getElementById('stage-dim-badge'),
      stageTurnBadge: document.getElementById('stage-turn-badge'),
      stageBanner: document.getElementById('stage-banner'),
      evalMount: document.getElementById('eval-bar-mount'),
      boardMount: document.getElementById('board-mount'),
      panelMount: document.getElementById('command-panel'),
      btnStart: document.getElementById('btn-start'),
      btnPrev: document.getElementById('btn-prev'),
      btnPlay: document.getElementById('btn-play'),
      btnNext: document.getElementById('btn-next'),
      btnEnd: document.getElementById('btn-end'),
      btnFlip: document.getElementById('btn-flip'),
      btnReset: document.getElementById('btn-reset'),
      speedSlider: document.getElementById('speed-slider'),
      speedLabel: document.getElementById('speed-label'),
    };

    this.evalBar = new EvalBar(this.els.evalMount);
    this.boardView = new BoardView(this.els.boardMount, {
      onSquareClick: (sq) => this._handleBoardClick(sq),
      onSquareRightClick: (sq) => this._handleBoardRightClick(sq),
      getDragInfo: (sq) => this._getBoardDragInfo(sq),
      onPieceSelectDown: (sq) => this._handlePieceSelectDown(sq),
      onPieceDeselect: () => this._handlePieceDeselect(),
      onPieceDrop: (fromSq, toSq) => this._handleBoardDrop(fromSq, toSq),
    });

    this.sandboxPanel = new SandboxPanel(this.els.panelMount, {
      onSelectPreset: (id) => this._sandboxSelectPreset(id),
      onApplyCustomSize: (r, c) => this._sandboxApplyCustomSize(r, c),
      onClearBoard: () => this._sandboxClearBoard(),
      onChangeMaxPlies: (p) => this._sandboxChangeMaxPlies(p),
      onToggleEditMode: () => this._sandboxToggleEditMode(),
      onToggleTurn: () => this._sandboxToggleTurn(),
      onSelectEditorColor: (c) => {
        this.sandbox.editorColor = c;
        this._renderAll();
      },
      onSelectEditorTool: (t) => {
        this.sandbox.editorTool = t;
        this._renderAll();
      },
      onChangeController: (side, val) => this._sandboxChangeController(side, val),
      onChangeDepth: (side, val) => {
        if (side === 'white') this.sandbox.whiteDepth = val;
        else this.sandbox.blackDepth = val;
      },
      onChangeTimeLimit: (ms) => {
        this.sandbox.timeLimitMs = ms;
      },
      onChangeNodeLimit: (n) => {
        this.sandbox.nodeLimit = n;
      },
      onJumpToPly: (ply) => this._sandboxJumpToPly(ply),
    });

    this.campaignPanel = new CampaignPanel(this.els.panelMount, {
      onSelectLevel: (id) => this._campaignSelectLevel(id),
      onSelectCustomLevel: (id) => {
        const found = this.savedCustomLevels.find((l) => l.id === id);
        if (found) this._campaignLoadLevelObject(found);
      },
      onSelectBuyTool: (tool) => {
        this.campaign.selectedBuyTool = tool;
        this._renderPanel();
      },
      onClearDeploy: () => this._campaignClearDeploy(),
      onStartBattle: () => this._campaignStartBattle(),
      onRetryDeploy: () => this._campaignRetryDeploy(),
      onConcede: () => this._campaignConcede(),
      onOpenWalkthrough: () => this._campaignOpenWalkthrough(),
      onWalkthroughStep: (delta) => this._campaignStepWalkthrough(delta),
      onToggleWalkthroughPlay: () => this._campaignToggleWalkthroughPlay(),
      onDeployRecommended: () => this._campaignDeployRecommended(),
      onJumpToPly: (ply) => this._campaignJumpToPly(ply),
      onSendToSolver: () => this._sendLevelToSolver(this.campaign.level),
    });

    this.solverPanel = new SolverPanel(this.els.panelMount, {
      onSelectScenario: (id) => this._solverSelectScenario(id),
      onSelectTarget: (t) => {
        this.solver.target = t;
        this._renderAll();
      },
      onChangeOption: (key, val) => {
        this.solver[key] = val;
        if (typeof val === 'boolean') this._renderPanel();
      },
      onTogglePoolPiece: (pieceTypeVal) => this._solverTogglePoolPiece(pieceTypeVal),
      onTogglePoolStyle: (styleId) => this._solverTogglePoolStyle(styleId),
      onToggleEditBoard: () => {
        this.solver.editBoardMode = !this.solver.editBoardMode;
        if (this.solver.editBoardMode) {
          this.solver.replayActive = false;
          this.solver.replayPlaying = false;
          if (!this.solver.customBoardOverride) {
            this.solver.customBoardOverride = cloneState(this._getSolverBaseState());
          }
          // Default to placing King if White has no King yet
          const counts = countPieces(this.solver.customBoardOverride);
          if (this.solver.editColor === WHITE && counts.wKings === 0) {
            this.solver.editTool = KING;
          }
        }
        this._renderAll();
      },
      onSelectSolverEditColor: (color) => {
        this.solver.editColor = color;
        if (color === WHITE) {
          const counts = countPieces(this._getSolverBaseState());
          this.solver.editTool = counts.wKings === 0 ? KING : QUEEN;
        } else {
          this.solver.editTool = ROOK;
        }
        this._renderPanel();
      },
      onSelectSolverEditTool: (t) => {
        this.solver.editTool = t;
        this._renderPanel();
      },
      onClearSolverWhite: () => {
        const cleaned = extractEnemyTemplate(this._getSolverBaseState());
        this.solver.customBoardOverride = cleaned;
        this.solver.editColor = WHITE;
        this.solver.editTool = KING;
        this.solver.result = null;
        this.solver.progress = null;
        this._renderAll();
      },
      onResetSolverBoard: () => {
        this.solver.customBoardOverride = null;
        this.solver.result = null;
        this.solver.progress = null;
        this._renderAll();
      },
      onTestExactPlacement: () => this._solverTestExactPlacement(),
      onStartSolver: () => this._solverStart(),
      onCancelSolver: () => this._solverCancel(),
      onWatchReplay: () => this._solverWatchReplay(),
      onPlayResultFormation: () => this._solverPlayFormation(),
      onLoadResultToSandbox: () => this._solverLoadResultToSandbox(),
      onSendResultToBuilder: () => this._solverSendResultToBuilder(),
    });

    this.builderPanel = new BuilderPanel(this.els.panelMount, {
      onUpdateDraftField: (key, val) => {
        this.builder.draft[key] = val;
        if (key === 'maxPlies') this.builder.state.maxPlies = val;
        this.builder.shareFeedback = '';
      },
      onResizeDraft: (newRows, newCols) => this._builderResize(newRows, newCols),
      onLoadTemplate: (tplKey) => this._builderLoadTemplate(tplKey),
      onSelectTool: (t) => {
        this.builder.tool = t;
        this._renderPanel();
      },
      onClearDraft: () => this._builderClearEnemies(),
      onPlayDraft: () => this._builderPlayDraft(),
      onSaveDraft: () => this._builderSaveDraft(),
      onSolveDraft: () => this._builderSolveDraft(),
      onCopyShareLink: () => this._builderCopyShareLink(this._buildCurrentDraftLevel()),
      onImportLink: (raw) => this._builderImportLink(raw),
      onSavedAction: (action, id) => this._builderSavedAction(action, id),
    });

    // Mode tabs
    this.els.tabs.forEach((tab) => {
      tab.addEventListener('click', () => this._switchMode(tab.dataset.mode));
    });

    // Transport buttons
    this.els.btnStart.addEventListener('click', () => this._transportJump('start'));
    this.els.btnPrev.addEventListener('click', () => this._transportStep(-1));
    this.els.btnPlay.addEventListener('click', () => this._transportTogglePlay());
    this.els.btnNext.addEventListener('click', () => this._transportStep(1));
    this.els.btnEnd.addEventListener('click', () => this._transportJump('end'));
    this.els.btnFlip.addEventListener('click', () => {
      this.flipped = !this.flipped;
      this._renderStage();
    });
    this.els.btnReset.addEventListener('click', () => this._transportReset());

    const syncSpeedSlider = () => {
      const s = this.els.speedSlider;
      const pct = ((Number(s.value) - Number(s.min)) / (Number(s.max) - Number(s.min))) * 100;
      s.style.setProperty('--slider-pct', `${pct.toFixed(1)}%`);
    };
    syncSpeedSlider();
    this.els.speedSlider.addEventListener('input', (e) => {
      this.speedDelayMs = Number(e.target.value);
      this.els.speedLabel.textContent = `${this.speedDelayMs}ms`;
      syncSpeedSlider();
    });
  }

  _switchMode(newMode) {
    if (this.mode === newMode) return;
    this._clearTimers();
    this._invalidatePendingAI();
    this.boardView.cancelPromotion();

    this.sandbox.isPlaying = false;
    this.campaign.walkthroughPlaying = false;
    this.solver.replayPlaying = false;

    this.mode = newMode;
    this.els.tabs.forEach((tab) => tab.classList.toggle('active', tab.dataset.mode === newMode));
    this._renderAll();
  }

  /* ============================ SANDBOX MODE ============================ */

  _getSandboxState() {
    return this.sandbox.history[this.sandbox.historyIndex].state;
  }

  _syncSandboxCaps(state) {
    const counts = countPieces(state);
    const cap = getSafeDepthCap(state.rows, state.cols, counts.wTotal + counts.bTotal);
    this.sandbox.whiteDepth = Math.min(this.sandbox.whiteDepth, cap.maxDepth);
    this.sandbox.blackDepth = Math.min(this.sandbox.blackDepth, cap.maxDepth);
  }

  _sandboxResetHistory(newState) {
    this._clearTimers();
    this._invalidatePendingAI();
    this.sandbox.isPlaying = false;
    this.sandbox.selectedSq = -1;
    this.sandbox.legalMovesForSelected = [];
    this.sandbox.telemetry = null;
    this.sandbox.history = [
      {
        state: newState,
        move: null,
        san: '',
        score: evaluatePosition(newState),
        mateIn: null,
      },
    ];
    this.sandbox.historyIndex = 0;
    this._syncSandboxCaps(newState);
  }

  _sandboxSelectPreset(presetId) {
    this.sandbox.presetId = presetId;
    this.sandbox.editMode = false;
    const st = createPresetState(presetId);
    this._sandboxResetHistory(st);
    this._renderAll();
    this._maybeTriggerSandboxBot();
  }

  _sandboxApplyCustomSize(rows, cols) {
    this.sandbox.presetId = 'custom';
    this.sandbox.editMode = false;
    const st = buildCustomSizedState(rows, cols);
    this._sandboxResetHistory(st);
    this._renderAll();
  }

  _sandboxClearBoard() {
    const cur = this._getSandboxState();
    this.sandbox.presetId = 'custom';
    this.sandbox.editMode = true;
    const st = createEmptyState(cur.rows, cur.cols, { maxPlies: cur.maxPlies });
    this._sandboxResetHistory(st);
    this._renderAll();
  }

  _sandboxChangeMaxPlies(maxPlies) {
    for (const entry of this.sandbox.history) {
      entry.state.maxPlies = maxPlies;
    }
    const cur = this._getSandboxState();
    this.els.stageDimBadge.textContent = `${cur.rows}×${cur.cols} · Turn ${cur.ply}/${cur.maxPlies}`;
  }

  _sandboxToggleEditMode() {
    this._clearTimers();
    this._invalidatePendingAI();
    this.sandbox.isPlaying = false;
    this.sandbox.selectedSq = -1;
    this.sandbox.legalMovesForSelected = [];
    this.sandbox.editMode = !this.sandbox.editMode;

    if (!this.sandbox.editMode) {
      const edited = cloneState(this._getSandboxState());
      edited.ply = 0;
      edited.halfMoveClock = 0;
      edited.enPassantSq = -1;
      refreshStateMetadata(edited, { autoCastling: true, resetInitialKings: true, resetCounts: true });
      this._sandboxResetHistory(edited);
      this._renderAll();
      this._maybeTriggerSandboxBot();
    } else {
      this._renderAll();
    }
  }

  _sandboxToggleTurn() {
    const st = cloneState(this._getSandboxState());
    st.turn = -st.turn;
    refreshStateMetadata(st, { resetInitialKings: true, resetCounts: true });
    this._sandboxResetHistory(st);
    this._renderAll();
  }

  _sandboxChangeController(side, val) {
    if (side === 'white') this.sandbox.whiteController = val;
    else this.sandbox.blackController = val;

    if (this.sandbox.whiteController === 'bot' && this.sandbox.blackController === 'bot') {
      this._renderAll();
    } else {
      this.sandbox.isPlaying = false;
      this._clearTimers();
      this._renderAll();
      this._maybeTriggerSandboxBot();
    }
  }

  _sandboxJumpToPly(ply) {
    this._clearTimers();
    this._invalidatePendingAI();
    this.sandbox.isPlaying = false;
    this.sandbox.selectedSq = -1;
    this.sandbox.legalMovesForSelected = [];
    this.sandbox.historyIndex = Math.max(0, Math.min(this.sandbox.history.length - 1, ply));
    this._renderAll();
  }

  _sandboxApplyMove(move, telemetry = null) {
    const curState = this._getSandboxState();
    const nextState = applyMove(curState, move);
    const san = formatMoveSAN(curState, move, nextState);
    const score = telemetry ? telemetry.score : evaluatePosition(nextState);
    const mateIn = telemetry ? telemetry.mateIn : null;

    if (this.sandbox.historyIndex < this.sandbox.history.length - 1) {
      this.sandbox.history = this.sandbox.history.slice(0, this.sandbox.historyIndex + 1);
    }

    this.sandbox.history.push({ state: nextState, move, san, score, mateIn });
    this.sandbox.historyIndex = this.sandbox.history.length - 1;
    this.sandbox.selectedSq = -1;
    this.sandbox.legalMovesForSelected = [];
    if (telemetry) this.sandbox.telemetry = telemetry;
    this._renderAll();
  }

  _isSandboxBotTurn(state) {
    if (this.sandbox.editMode) return false;
    const ctrl = state.turn === WHITE ? this.sandbox.whiteController : this.sandbox.blackController;
    return ctrl === 'bot';
  }

  _maybeTriggerSandboxBot(forceSingleStep = false) {
    if (this.mode !== 'sandbox' || this.sandbox.editMode) return;
    if (this.sandbox.historyIndex !== this.sandbox.history.length - 1) return;

    const state = this._getSandboxState();
    const outcome = getGameOutcome(state);
    if (outcome) {
      this.sandbox.isPlaying = false;
      this._renderAll();
      return;
    }

    const bothBots = this.sandbox.whiteController === 'bot' && this.sandbox.blackController === 'bot';
    if (!forceSingleStep && bothBots && !this.sandbox.isPlaying) {
      return;
    }
    if (!this._isSandboxBotTurn(state) && !forceSingleStep) {
      return;
    }

    const depth = state.turn === WHITE ? this.sandbox.whiteDepth : this.sandbox.blackDepth;
    const delay = bothBots && !forceSingleStep ? this.speedDelayMs : 120;

    this._clearTimers();
    this.playTimer = setTimeout(async () => {
      if (this.mode !== 'sandbox') return;
      const latest = this._getSandboxState();
      if (getGameOutcome(latest)) return;

      try {
        const { reqId, res } = await this._computeAIMoveAsync(latest, {
          depth,
          timeLimitMs: this.sandbox.timeLimitMs,
          nodeLimit: this.sandbox.nodeLimit,
        });
        if (reqId !== this.aiPendingReqId || this.mode !== 'sandbox') return;
        if (!res.bestMove) {
          this.sandbox.isPlaying = false;
          this._renderAll();
          return;
        }
        this._sandboxApplyMove(res.bestMove, res);

        if (!forceSingleStep && (this.sandbox.isPlaying || !bothBots)) {
          this._maybeTriggerSandboxBot(false);
        }
      } catch {
        this.sandbox.isPlaying = false;
        this._renderAll();
      }
    }, delay);
  }

  /* ============================ CAMPAIGN MODE ============================ */

  _campaignLoadLevelObject(levelObj, bannerNote = null) {
    this._clearTimers();
    this._invalidatePendingAI();
    this.campaign.level = levelObj;
    this.campaign.phase = 'deploy';
    this.campaign.deployState = createLevelDeploymentState(levelObj);
    this.campaign.selectedBuyTool = KING;
    this.campaign.deployedCost = 0;
    this.campaign.history = [];
    this.campaign.historyIndex = 0;
    this.campaign.selectedSq = -1;
    this.campaign.legalMovesForSelected = [];
    this.campaign.lastOutcome = null;
    this.campaign.walkthrough = null;
    this.campaign.walkthroughStep = 0;
    this.campaign.walkthroughPlaying = false;
    this.campaign.sharedBanner = bannerNote;
    this._renderAll();
  }

  _campaignSelectLevel(levelId) {
    this._campaignLoadLevelObject(getLevelById(levelId));
  }

  _campaignClearDeploy() {
    this.campaign.deployState = createLevelDeploymentState(this.campaign.level);
    this.campaign.selectedBuyTool = KING;
    this._renderAll();
  }

  _campaignDeployClick(sq, forceErase = false) {
    const { level, deployState, selectedBuyTool } = this.campaign;
    if (!isSquareInDeploymentZone(level, sq)) return;

    const existing = deployState.squares[sq];
    if (pieceColor(existing) === BLACK) return;

    const next = cloneState(deployState);
    const counts = countPieces(next);

    if (forceErase || selectedBuyTool === 'erase') {
      if (pieceColor(existing) === WHITE) {
        next.squares[sq] = EMPTY;
      }
    } else {
      const targetPiece = makePiece(WHITE, selectedBuyTool);
      if (existing === targetPiece) {
        next.squares[sq] = EMPTY;
      } else {
        const refund = pieceColor(existing) === WHITE ? POINT_COSTS[pieceType(existing)] : 0;
        const cost = POINT_COSTS[selectedBuyTool];
        const newSpent = counts.wPoints - refund + cost;
        if (selectedBuyTool === KING && counts.wKings >= 1 && pieceType(existing) !== KING) {
          return;
        }
        if (newSpent > level.budget) return;
        next.squares[sq] = targetPiece;
      }
    }

    refreshStateMetadata(next, { resetInitialKings: true, resetCounts: true });
    this.campaign.deployState = next;

    const afterCounts = countPieces(next);
    if (this.campaign.selectedBuyTool === KING && afterCounts.wKings >= 1) {
      const left = level.budget - afterCounts.wPoints;
      if (left >= 9) this.campaign.selectedBuyTool = QUEEN;
      else if (left >= 5) this.campaign.selectedBuyTool = ROOK;
      else if (left >= 3) this.campaign.selectedBuyTool = KNIGHT;
      else if (left >= 1) this.campaign.selectedBuyTool = PAWN;
    }

    this._renderAll();
  }

  _campaignStartBattle() {
    const start = cloneState(this.campaign.deployState);
    start.turn = WHITE;
    start.ply = 0;
    refreshStateMetadata(start, { resetInitialKings: true, resetCounts: true });

    this.campaign.deployedCost = countPieces(start).wPoints;
    this.campaign.sharedBanner = null;
    this.campaign.phase = 'play';
    this.campaign.lastOutcome = null;
    this.campaign.selectedSq = -1;
    this.campaign.legalMovesForSelected = [];
    this.campaign.history = [
      {
        state: start,
        move: null,
        san: '',
        score: evaluatePosition(start),
        mateIn: null,
      },
    ];
    this.campaign.historyIndex = 0;
    this._renderAll();
  }

  _campaignRetryDeploy() {
    this._clearTimers();
    this._invalidatePendingAI();
    this.campaign.walkthroughPlaying = false;
    this.campaign.phase = 'deploy';
    this.campaign.selectedSq = -1;
    this.campaign.legalMovesForSelected = [];
    this.campaign.lastOutcome = null;
    this._renderAll();
  }

  _campaignConcede() {
    this._clearTimers();
    this._invalidatePendingAI();
    this.campaign.unlockedLevels.add(this.campaign.level.id);
    this.campaign.lastOutcome = {
      winner: BLACK,
      reason: 'resigned',
      label: 'Attempt Conceded — Walkthrough Unlocked',
    };
    this._campaignOpenWalkthrough();
  }

  _campaignOpenWalkthrough() {
    if (this.campaign.level.isCustom) return;
    this._clearTimers();
    this._invalidatePendingAI();
    this.campaign.unlockedLevels.add(this.campaign.level.id);
    this.campaign.walkthrough = buildLevelWalkthrough(this.campaign.level);
    this.campaign.walkthroughStep = 0;
    this.campaign.walkthroughPlaying = false;
    this.campaign.phase = 'walkthrough';
    this._renderAll();
  }

  _campaignStepWalkthrough(delta) {
    if (!this.campaign.walkthrough) return;
    const maxIdx = this.campaign.walkthrough.steps.length - 1;
    this.campaign.walkthroughStep = Math.max(0, Math.min(maxIdx, this.campaign.walkthroughStep + delta));
    if (this.campaign.walkthroughStep >= maxIdx) {
      this.campaign.walkthroughPlaying = false;
      this._clearTimers();
    }
    this._renderAll();
  }

  _campaignToggleWalkthroughPlay() {
    if (!this.campaign.walkthrough) return;
    if (this.campaign.walkthroughPlaying) {
      this.campaign.walkthroughPlaying = false;
      this._clearTimers();
      this._renderAll();
      return;
    }

    const maxIdx = this.campaign.walkthrough.steps.length - 1;
    if (this.campaign.walkthroughStep >= maxIdx) {
      this.campaign.walkthroughStep = 0;
    }
    this.campaign.walkthroughPlaying = true;
    this._renderAll();

    const advance = () => {
      if (this.mode !== 'campaign' || !this.campaign.walkthroughPlaying) return;
      if (this.campaign.walkthroughStep >= maxIdx) {
        this.campaign.walkthroughPlaying = false;
        this._renderAll();
        return;
      }
      this.campaign.walkthroughStep++;
      this._renderAll();
      this.playTimer = setTimeout(advance, Math.max(450, this.speedDelayMs));
    };
    this.playTimer = setTimeout(advance, Math.max(450, this.speedDelayMs));
  }

  _campaignDeployRecommended() {
    this._clearTimers();
    this.campaign.walkthroughPlaying = false;
    this.campaign.deployState = createLevelSolutionStartState(this.campaign.level);
    this.campaign.phase = 'deploy';
    this._renderAll();
  }

  _campaignJumpToPly(ply) {
    this.campaign.selectedSq = -1;
    this.campaign.legalMovesForSelected = [];
    this.campaign.historyIndex = Math.max(0, Math.min(this.campaign.history.length - 1, ply));
    this._renderAll();
  }

  _campaignApplyPlayerMove(move) {
    const cur = this.campaign.history[this.campaign.historyIndex].state;
    const next = applyMove(cur, move);
    const san = formatMoveSAN(cur, move, next);

    if (this.campaign.historyIndex < this.campaign.history.length - 1) {
      this.campaign.history = this.campaign.history.slice(0, this.campaign.historyIndex + 1);
    }

    this.campaign.history.push({
      state: next,
      move,
      san,
      score: evaluatePosition(next),
      mateIn: null,
    });
    this.campaign.historyIndex = this.campaign.history.length - 1;
    this.campaign.selectedSq = -1;
    this.campaign.legalMovesForSelected = [];

    const outcome = getGameOutcome(next);
    if (outcome) {
      this._campaignFinish(outcome);
      return;
    }

    this._renderAll();
    this._campaignTriggerBotReply();
  }

  async _campaignTriggerBotReply() {
    const latest = this.campaign.history[this.campaign.historyIndex].state;
    if (this.mode !== 'campaign' || this.campaign.phase !== 'play' || latest.turn !== BLACK) return;

    const { level } = this.campaign;
    const cap = getSafeDepthCap(level.rows, level.cols);

    this._clearTimers();
    this.playTimer = setTimeout(async () => {
      if (this.mode !== 'campaign' || this.campaign.phase !== 'play') return;
      try {
        const { reqId, res } = await this._computeAIMoveAsync(latest, {
          depth: level.botDepth,
          timeLimitMs: cap.defaultTimeMs,
          nodeLimit: cap.defaultNodeLimit,
        });
        if (reqId !== this.aiPendingReqId || this.mode !== 'campaign' || this.campaign.phase !== 'play') {
          return;
        }
        if (!res.bestMove) {
          this._campaignFinish(getGameOutcome(latest) || { winner: 0, reason: 'stalemate', label: 'Draw' });
          return;
        }

        const next = applyMove(latest, res.bestMove);
        const san = formatMoveSAN(latest, res.bestMove, next);
        this.campaign.history.push({
          state: next,
          move: res.bestMove,
          san,
          score: res.score,
          mateIn: res.mateIn,
        });
        this.campaign.historyIndex = this.campaign.history.length - 1;

        const outcome = getGameOutcome(next);
        if (outcome) {
          this._campaignFinish(outcome);
        } else {
          this._renderAll();
        }
      } catch {
        this._renderAll();
      }
    }, 220);
  }

  _campaignFinish(outcome) {
    this.campaign.lastOutcome = outcome;
    this.campaign.phase = 'finished';
    this.campaign.unlockedLevels.add(this.campaign.level.id);
    if (outcome.winner === WHITE) {
      if (!this.campaign.level.isCustom) {
        this.campaign.clearedLevels.add(this.campaign.level.id);
        saveSet(STORAGE_CLEARED_KEY, this.campaign.clearedLevels);
      }
      const par = this.campaign.level.recommendedPoints ?? this.campaign.level.budget;
      if (this.campaign.deployedCost <= par) {
        this.campaign.parStars.add(this.campaign.level.id);
        saveSet(STORAGE_STARS_KEY, this.campaign.parStars);
      }
    }
    this._renderAll();
  }

  /* ============================ SOLVER LAB MODE ============================ */

  _getSolverScenarioMeta() {
    if (this.solver.scenarioId === 'sandbox') {
      return { baseState: extractEnemyTemplate(this._getSandboxState()), par: null };
    }
    if (this.solver.scenarioId.startsWith('custom:')) {
      const cid = this.solver.scenarioId.slice('custom:'.length);
      const customLv = this.savedCustomLevels.find((l) => l.id === cid);
      if (customLv) {
        return { baseState: createLevelDeploymentState(customLv), par: customLv.recommendedPoints };
      }
    }
    const level = getLevelById(this.solver.scenarioId);
    return { baseState: createLevelDeploymentState(level), par: level.recommendedPoints };
  }

  _getSolverBaseState() {
    if (this.solver.customBoardOverride) {
      return this.solver.customBoardOverride;
    }
    return this._getSolverScenarioMeta().baseState;
  }

  _sendLevelToSolver(levelObj) {
    this.solver.customBoardOverride = createLevelDeploymentState(levelObj);
    if (levelObj.isCustom) {
      this.savedCustomLevels = saveCustomLevelToStorage(levelObj);
      this.solver.scenarioId = `custom:${levelObj.id}`;
    } else {
      this.solver.scenarioId = levelObj.id;
    }
    this.solver.maxBudget = Math.min(35, Math.max(8, levelObj.budget));
    this.solver.startBudget = 1;
    this.solver.replayActive = false;
    this.solver.result = null;
    this.solver.progress = null;
    this._switchMode('solver');
  }

  _solverSelectScenario(scenarioId) {
    this.solver.scenarioId = scenarioId;
    this.solver.customBoardOverride = null;
    this.solver.editBoardMode = false;
    this.solver.replayActive = false;
    this.solver.replayPlaying = false;
    this.solver.result = null;
    this.solver.progress = null;
    if (scenarioId.startsWith('custom:')) {
      const clv = this.savedCustomLevels.find((l) => l.id === scenarioId.slice(7));
      if (clv) this.solver.maxBudget = Math.min(35, Math.max(8, clv.budget));
    } else if (scenarioId !== 'sandbox') {
      const lv = getLevelById(scenarioId);
      this.solver.maxBudget = Math.min(35, Math.max(8, lv.budget));
    }
    this.solver.startBudget = Math.min(this.solver.startBudget, this.solver.maxBudget);
    this._renderAll();
  }

  _solverTogglePoolPiece(type) {
    const cur = this.solver.allowedPieces;
    if (cur.includes(type)) {
      if (cur.length <= 1) return; // Always keep at least 1 piece type enabled
      this.solver.allowedPieces = cur.filter((t) => t !== type);
    } else {
      this.solver.allowedPieces = [...cur, type];
    }
    this._renderPanel();
  }

  _solverTogglePoolStyle(styleId) {
    const cur = this.solver.allowedStyles;
    if (cur.includes(styleId)) {
      if (cur.length <= 1) return;
      this.solver.allowedStyles = cur.filter((s) => s !== styleId);
    } else {
      this.solver.allowedStyles = [...cur, styleId];
    }
    this._renderPanel();
  }

  _solverTestExactPlacement() {
    if (!this.solverWorker) return;
    const baseState = cloneState(this._getSolverBaseState());
    const counts = countPieces(baseState);
    if (counts.wTotal === 0 || counts.bTotal === 0) return;

    this._clearTimers();
    this.solver.editBoardMode = false;
    this.solver.replayActive = false;
    this.solver.replayPlaying = false;
    this.solver.running = true;
    this.solver.progress = null;
    this.solver.result = null;
    this._renderAll();

    baseState.turn = WHITE;
    baseState.ply = 0;
    baseState.halfMoveClock = 0;
    baseState.enPassantSq = -1;
    refreshStateMetadata(baseState, { resetInitialKings: true, resetCounts: true });

    this.solverWorker.postMessage({
      type: 'TEST_PLACEMENT',
      payload: {
        state: serializeState(baseState),
        target: this.solver.target,
        allowWinForDraw: this.solver.allowWinForDraw,
        whiteDepth: this.solver.depth,
        blackDepth: this.solver.depth,
        maxPlies: this.solver.maxPlies,
        timePerMoveMs: 140,
        nodeLimit: 18000,
      },
    });
  }

  _solverStart() {
    if (!this.solverWorker) return;
    this._clearTimers();
    this.solver.editBoardMode = false;
    this.solver.replayActive = false;
    this.solver.replayPlaying = false;
    this.solver.running = true;
    this.solver.progress = null;
    this.solver.result = null;
    this._renderAll();

    const baseState = this._getSolverBaseState();
    const counts = countPieces(baseState);
    const usePinned = this.solver.keepPinnedWhite && counts.wTotal > 0;

    this.solverWorker.postMessage({
      type: 'START_SOLVER',
      payload: {
        baseState: serializeState(baseState),
        target: this.solver.target,
        allowWinForDraw: this.solver.allowWinForDraw,
        startBudget: usePinned ? counts.wPoints : this.solver.startBudget,
        maxBudget: Math.max(this.solver.maxBudget, usePinned ? counts.wPoints : 1),
        maxSimulations: this.solver.maxSimulations,
        whiteDepth: this.solver.depth,
        blackDepth: this.solver.depth,
        maxPlies: this.solver.maxPlies,
        timePerMoveMs: 110,
        nodeLimit: 14000,
        includeKing: this.solver.includeKing,
        allowedPieces: this.solver.allowedPieces,
        allowedStyles: this.solver.allowedStyles,
        keepPinnedWhite: usePinned,
      },
    });
  }

  _solverCancel() {
    if (this.solverWorker && this.solver.running) {
      this.solverWorker.postMessage({ type: 'CANCEL_SOLVER' });
    }
  }

  _handleSolverWorkerMessage(msg) {
    const { type, payload } = msg || {};
    if (type === 'PROGRESS') {
      this.solver.progress = payload;
      this._updateHeaderStatus();
      if (this.mode === 'solver') this._renderPanel();
    } else if (type === 'RESULT' || type === 'CANCELLED') {
      this.solver.running = false;
      const hydrated = {
        ...payload,
        startState: payload.startState ? deserializeState(payload.startState) : null,
        bestCloseAttempt: payload.bestCloseAttempt
          ? {
              ...payload.bestCloseAttempt,
              startState: deserializeState(payload.bestCloseAttempt.startState),
            }
          : null,
      };
      this.solver.result = hydrated;
      this._updateHeaderStatus();
      this._renderAll();
    } else if (type === 'ERROR') {
      this.solver.running = false;
      this.solver.progress = {
        currentBudget: 0,
        maxBudget: this.solver.maxBudget,
        simulationsRun: 0,
        maxSimulations: this.solver.maxSimulations,
        currentComposition: 'Error',
        style: '-',
        lastOutcome: payload?.message || 'Unknown worker error',
        elapsedMs: 0,
        testedBudgets: [],
      };
      this._renderAll();
    }
  }

  _solverWatchReplay() {
    const res = this.solver.result;
    if (!res || !res.startState || !res.moves || res.moves.length === 0) return;

    const history = [
      {
        state: res.startState,
        move: null,
        san: '',
        score: evaluatePosition(res.startState),
        mateIn: null,
      },
    ];
    let st = res.startState;
    for (const mv of res.moves) {
      const next = applyMove(st, mv);
      history.push({
        state: next,
        move: mv,
        san: mv.san || formatMoveSAN(st, mv, next),
        score: mv.score ?? evaluatePosition(next),
        mateIn: mv.mateIn ?? null,
      });
      st = next;
    }

    this._clearTimers();
    this.solver.editBoardMode = false;
    this.solver.replayActive = true;
    this.solver.replayHistory = history;
    this.solver.replayIndex = 0;
    this.solver.replayPlaying = true;
    this._renderAll();
    this._solverAdvanceReplayLoop();
  }

  _solverAdvanceReplayLoop() {
    this._clearTimers();
    if (this.mode !== 'solver' || !this.solver.replayActive || !this.solver.replayPlaying) return;
    if (this.solver.replayIndex >= this.solver.replayHistory.length - 1) {
      this.solver.replayPlaying = false;
      this._renderAll();
      return;
    }

    this.playTimer = setTimeout(() => {
      if (this.mode !== 'solver' || !this.solver.replayPlaying) return;
      this.solver.replayIndex++;
      if (this.solver.replayIndex >= this.solver.replayHistory.length - 1) {
        this.solver.replayPlaying = false;
        this._renderAll();
        return;
      }
      this._renderStage();
      this._solverAdvanceReplayLoop();
    }, this.speedDelayMs);
  }

  _solverPlayFormation() {
    const res = this.solver.result;
    if (!res || !res.startState) return;
    this.sandbox.presetId = 'custom';
    this.sandbox.editMode = false;
    this.sandbox.whiteController = 'human';
    this.sandbox.blackController = 'bot';
    this.sandbox.blackDepth = this.solver.depth;
    this._sandboxResetHistory(cloneState(res.startState));
    this._switchMode('sandbox');
  }

  _solverLoadResultToSandbox() {
    const res = this.solver.result;
    if (!res || !res.startState) return;
    this.sandbox.presetId = 'custom';
    this.sandbox.editMode = false;
    this._sandboxResetHistory(cloneState(res.startState));
    this._switchMode('sandbox');
  }

  _solverSendResultToBuilder() {
    const res = this.solver.result;
    const base = this._getSolverBaseState();
    const enemies = listArmyPieces(base, BLACK).map((p) => ({
      square: p.square,
      color: BLACK,
      type: p.type,
    }));
    const par = res?.found ? res.minPoints : Math.max(1, countPieces(base).bPoints);
    const budget = Math.min(45, par + 6);
    this._builderLoadObject(
      normalizeCustomLevel({
        title: `Solver Puzzle (${par}pt Par)`,
        tacticalBrief: `Can you beat the Solver's ${par}-point benchmark on this ${base.rows}×${base.cols} board?`,
        rows: base.rows,
        cols: base.cols,
        budget,
        recommendedPoints: par,
        botDepth: this.solver.depth,
        maxPlies: this.solver.maxPlies,
        enemyPieces: enemies,
      })
    );
    this._switchMode('builder');
  }

  /* ============================ LEVEL BUILDER MODE ============================ */

  _buildCurrentDraftLevel() {
    const enemies = listArmyPieces(this.builder.state, BLACK).map((p) => ({
      square: p.square,
      color: BLACK,
      type: p.type,
    }));
    return normalizeCustomLevel({
      ...this.builder.draft,
      enemyPieces: enemies,
    });
  }

  _builderLoadObject(levelObj) {
    this.builder.draft = {
      id: levelObj.id,
      title: levelObj.title,
      tacticalBrief: levelObj.tacticalBrief,
      rows: levelObj.rows,
      cols: levelObj.cols,
      budget: levelObj.budget,
      recommendedPoints: levelObj.recommendedPoints,
      botDepth: levelObj.botDepth,
      maxPlies: levelObj.maxPlies,
    };
    this.builder.state = createLevelDeploymentState(levelObj);
    this.builder.shareFeedback = '';
    this.builder.importError = '';
    this._renderAll();
  }

  _builderLoadTemplate(tplKey) {
    const tpl = BUILDER_TEMPLATES[tplKey];
    if (!tpl) return;
    const norm = normalizeCustomLevel({ ...tpl.level, id: null });
    this._builderLoadObject(norm);
  }

  _builderResize(newRows, newCols) {
    const rows = newRows ?? this.builder.draft.rows;
    const cols = newCols ?? this.builder.draft.cols;
    const oldState = this.builder.state;
    const preserved = [];

    for (let sq = 0; sq < oldState.squares.length; sq++) {
      const p = oldState.squares[sq];
      if (pieceColor(p) !== BLACK) continue;
      const r = Math.floor(sq / oldState.cols);
      const c = sq % oldState.cols;
      if (r < rows - 2 && c < cols) {
        preserved.push({ row: r, col: c, color: BLACK, type: pieceType(p) });
      }
    }

    const cap = getSafeDepthCap(rows, cols);
    this.builder.draft.rows = rows;
    this.builder.draft.cols = cols;
    this.builder.draft.botDepth = Math.min(this.builder.draft.botDepth, cap.maxDepth);
    this.builder.state = createStateFromPieces(rows, cols, preserved, {
      maxPlies: this.builder.draft.maxPlies,
      turn: WHITE,
    });
    this._renderAll();
  }

  _builderClearEnemies() {
    this.builder.state = createEmptyState(this.builder.draft.rows, this.builder.draft.cols, {
      maxPlies: this.builder.draft.maxPlies,
    });
    this._renderAll();
  }

  _builderSaveDraft() {
    const levelObj = this._buildCurrentDraftLevel();
    this.builder.draft.id = levelObj.id;
    this.savedCustomLevels = saveCustomLevelToStorage(levelObj);
    this.builder.shareFeedback = `Saved "${levelObj.title}" to your custom levels library!`;
    this._renderAll();
  }

  _builderPlayDraft() {
    const levelObj = this._buildCurrentDraftLevel();
    this.builder.draft.id = levelObj.id;
    this.savedCustomLevels = saveCustomLevelToStorage(levelObj);
    this._campaignLoadLevelObject(levelObj);
    this._switchMode('campaign');
  }

  _builderSolveDraft() {
    const levelObj = this._buildCurrentDraftLevel();
    this.builder.draft.id = levelObj.id;
    this.savedCustomLevels = saveCustomLevelToStorage(levelObj);
    this._sendLevelToSolver(levelObj);
  }

  async _builderCopyShareLink(levelObj) {
    const url = buildShareUrl(levelObj);
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
        copied = true;
      }
    } catch {
      copied = false;
    }
    this.builder.shareFeedback = copied
      ? `Share link copied! (${url.length} chars) Anyone opening it can play "${levelObj.title}".`
      : `Share URL ready — copy from address bar after opening or share: ${url}`;
    try {
      window.history.replaceState(null, '', `#level=${url.split('#level=')[1]}`);
    } catch {
      // Ignore history restriction
    }
    this._renderPanel();
  }

  _builderImportLink(raw) {
    const decoded = decodeCustomLevel(raw);
    if (!decoded) {
      this.builder.importError = 'Invalid level link or share code. Make sure it includes #level=...';
      this._renderPanel();
      return;
    }
    this.savedCustomLevels = saveCustomLevelToStorage(decoded);
    this._builderLoadObject(decoded);
    this.builder.shareFeedback = `Imported "${decoded.title}"! Click "▶ Play Level" to play it now.`;
    this._renderAll();
  }

  _builderSavedAction(action, id) {
    const target = this.savedCustomLevels.find((l) => l.id === id);
    if (!target) return;
    if (action === 'play') {
      this._campaignLoadLevelObject(target);
      this._switchMode('campaign');
    } else if (action === 'solve') {
      this._sendLevelToSolver(target);
    } else if (action === 'edit') {
      this._builderLoadObject(target);
    } else if (action === 'share') {
      this._builderCopyShareLink(target);
    } else if (action === 'delete') {
      this.savedCustomLevels = deleteCustomLevelFromStorage(id);
      this._renderAll();
    }
  }

  /* ============================ BOARD INTERACTION ============================ */

  _getBoardDragInfo(sq) {
    if (this.mode === 'sandbox') {
      const state = this._getSandboxState();
      const piece = state.squares[sq];
      if (piece === EMPTY) return { allowed: false };

      if (this.sandbox.editMode) {
        if (this.sandbox.editorTool === 'erase') return { allowed: false };
        return { allowed: true, mode: 'edit', pieceCode: piece, alreadySelected: false };
      }

      if (getGameOutcome(state) || this._isSandboxBotTurn(state)) return { allowed: false };
      if (pieceColor(piece) !== state.turn) return { allowed: false };
      return {
        allowed: true,
        mode: 'play',
        pieceCode: piece,
        alreadySelected: this.sandbox.selectedSq === sq,
      };
    }

    if (this.mode === 'campaign') {
      if (this.campaign.phase === 'deploy') {
        const piece = this.campaign.deployState.squares[sq];
        if (pieceColor(piece) !== WHITE || this.campaign.selectedBuyTool === 'erase') {
          return { allowed: false };
        }
        return { allowed: true, mode: 'edit', pieceCode: piece, alreadySelected: false };
      }
      if (this.campaign.phase === 'play') {
        if (this.campaign.historyIndex !== this.campaign.history.length - 1) {
          return { allowed: false };
        }
        const state = this.campaign.history[this.campaign.historyIndex].state;
        const piece = state.squares[sq];
        if (state.turn !== WHITE || getGameOutcome(state) || pieceColor(piece) !== WHITE) {
          return { allowed: false };
        }
        return {
          allowed: true,
          mode: 'play',
          pieceCode: piece,
          alreadySelected: this.campaign.selectedSq === sq,
        };
      }
    }

    if (this.mode === 'builder') {
      const piece = this.builder.state.squares[sq];
      if (pieceColor(piece) !== BLACK || this.builder.tool === 'erase') return { allowed: false };
      return { allowed: true, mode: 'edit', pieceCode: piece, alreadySelected: false };
    }

    if (this.mode === 'solver' && this.solver.editBoardMode && !this.solver.running) {
      const st = this._getSolverBaseState();
      const piece = st.squares[sq];
      if (piece === EMPTY || this.solver.editTool === 'erase') {
        return { allowed: false };
      }
      return { allowed: true, mode: 'edit', pieceCode: piece, alreadySelected: false };
    }

    return { allowed: false };
  }

  _handlePieceSelectDown(sq) {
    if (this.mode === 'sandbox' && !this.sandbox.editMode) {
      const state = this._getSandboxState();
      if (getGameOutcome(state) || this._isSandboxBotTurn(state)) return;
      if (pieceColor(state.squares[sq]) === state.turn) {
        const allLegal = generateLegalMoves(state);
        this.sandbox.selectedSq = sq;
        this.sandbox.legalMovesForSelected = allLegal.filter((m) => m.from === sq);
        this._renderStage();
      }
    } else if (this.mode === 'campaign' && this.campaign.phase === 'play') {
      if (this.campaign.historyIndex !== this.campaign.history.length - 1) return;
      const state = this.campaign.history[this.campaign.historyIndex].state;
      if (state.turn !== WHITE || getGameOutcome(state)) return;
      if (pieceColor(state.squares[sq]) === WHITE) {
        const allLegal = generateLegalMoves(state);
        this.campaign.selectedSq = sq;
        this.campaign.legalMovesForSelected = allLegal.filter((m) => m.from === sq);
        this._renderStage();
      }
    }
  }

  _handlePieceDeselect() {
    if (this.mode === 'sandbox') {
      this.sandbox.selectedSq = -1;
      this.sandbox.legalMovesForSelected = [];
      this._renderStage();
    } else if (this.mode === 'campaign') {
      this.campaign.selectedSq = -1;
      this.campaign.legalMovesForSelected = [];
      this._renderStage();
    }
  }

  async _handleBoardDrop(fromSq, toSq) {
    if (this.mode === 'sandbox') {
      if (this.sandbox.editMode) {
        const st = cloneState(this._getSandboxState());
        const moving = st.squares[fromSq];
        if (moving === EMPTY) return;
        st.squares[fromSq] = EMPTY;
        st.squares[toSq] = moving;
        refreshStateMetadata(st, { resetInitialKings: true, resetCounts: true });
        this._sandboxResetHistory(st);
        this._renderAll();
        return;
      }

      const state = this._getSandboxState();
      if (getGameOutcome(state) || this._isSandboxBotTurn(state)) return;
      await this._executeHumanMoveIfLegal(fromSq, toSq, state, (move) => {
        this._sandboxApplyMove(move);
        this._maybeTriggerSandboxBot(false);
      });
      return;
    }

    if (this.mode === 'campaign') {
      if (this.campaign.phase === 'deploy') {
        const { level, deployState } = this.campaign;
        if (!isSquareInDeploymentZone(level, toSq)) return;
        if (pieceColor(deployState.squares[fromSq]) !== WHITE) return;
        if (pieceColor(deployState.squares[toSq]) === BLACK) return;

        const next = cloneState(deployState);
        const tmp = next.squares[toSq];
        next.squares[toSq] = next.squares[fromSq];
        next.squares[fromSq] = tmp;
        refreshStateMetadata(next, { resetInitialKings: true, resetCounts: true });
        this.campaign.deployState = next;
        this._renderAll();
        return;
      }

      if (this.campaign.phase === 'play') {
        if (this.campaign.historyIndex !== this.campaign.history.length - 1) return;
        const state = this.campaign.history[this.campaign.historyIndex].state;
        if (state.turn !== WHITE || getGameOutcome(state)) return;
        await this._executeHumanMoveIfLegal(fromSq, toSq, state, (move) =>
          this._campaignApplyPlayerMove(move)
        );
      }
      return;
    }

    if (this.mode === 'builder') {
      const st = cloneState(this.builder.state);
      const toRow = Math.floor(toSq / st.cols);
      if (toRow >= st.rows - 2) return; // Keep enemy pieces out of player deployment zone
      const tmp = st.squares[toSq];
      st.squares[toSq] = st.squares[fromSq];
      st.squares[fromSq] = tmp;
      refreshStateMetadata(st, { resetInitialKings: true, resetCounts: true });
      this.builder.state = st;
      this._renderAll();
      return;
    }

    if (this.mode === 'solver' && this.solver.editBoardMode && !this.solver.running) {
      const st = cloneState(this._getSolverBaseState());
      const moving = st.squares[fromSq];
      if (moving === EMPTY) return;
      // Allow dragging White units to any empty square or swapping with White; keep Black pieces above deployment if desired or anywhere empty
      const tmp = st.squares[toSq];
      st.squares[toSq] = moving;
      st.squares[fromSq] = tmp;
      refreshStateMetadata(st, { resetInitialKings: true, resetCounts: true });
      this.solver.customBoardOverride = st;
      this.solver.result = null;
      this._renderAll();
    }
  }

  async _executeHumanMoveIfLegal(fromSq, toSq, state, onMoveSelected) {
    const allLegal = generateLegalMoves(state);
    const matching = allLegal.filter((m) => m.from === fromSq && m.to === toSq);
    if (matching.length === 0) return false;

    let chosen = matching[0];
    if (matching.length > 1 && matching[0].promotion) {
      const promoType = await this.boardView.askPromotion(state.turn);
      if (!promoType) return false;
      chosen = matching.find((m) => m.promotion === promoType) || matching[0];
    }
    onMoveSelected(chosen);
    return true;
  }

  _paintEnemySquare(state, sq, tool, forceErase = false) {
    const row = Math.floor(sq / state.cols);
    if (row >= state.rows - 2) return null; // Reserve bottom 2 rows for White deployment
    const next = cloneState(state);
    if (forceErase || tool === 'erase') {
      next.squares[sq] = EMPTY;
    } else {
      const targetPiece = makePiece(BLACK, tool);
      next.squares[sq] = next.squares[sq] === targetPiece ? EMPTY : targetPiece;
    }
    refreshStateMetadata(next, { resetInitialKings: true, resetCounts: true });
    return next;
  }

  async _handleBoardClick(sq) {
    if (this.mode === 'sandbox') {
      if (this.sandbox.editMode) {
        const st = cloneState(this._getSandboxState());
        if (this.sandbox.editorTool === 'erase') {
          st.squares[sq] = EMPTY;
        } else {
          const piece = makePiece(this.sandbox.editorColor, this.sandbox.editorTool);
          st.squares[sq] = st.squares[sq] === piece ? EMPTY : piece;
        }
        refreshStateMetadata(st, { resetInitialKings: true, resetCounts: true });
        this._sandboxResetHistory(st);
        this._renderAll();
        return;
      }

      const state = this._getSandboxState();
      if (getGameOutcome(state)) return;
      if (this._isSandboxBotTurn(state)) return;

      await this._handleHumanMoveClick(sq, state, this.sandbox, (move) => {
        this._sandboxApplyMove(move);
        this._maybeTriggerSandboxBot(false);
      });
    } else if (this.mode === 'campaign') {
      if (this.campaign.phase === 'deploy') {
        this._campaignDeployClick(sq, false);
        return;
      }
      if (this.campaign.phase !== 'play') return;
      if (this.campaign.historyIndex !== this.campaign.history.length - 1) return;

      const state = this.campaign.history[this.campaign.historyIndex].state;
      if (state.turn !== WHITE || getGameOutcome(state)) return;

      await this._handleHumanMoveClick(sq, state, this.campaign, (move) =>
        this._campaignApplyPlayerMove(move)
      );
    } else if (this.mode === 'builder') {
      const updated = this._paintEnemySquare(this.builder.state, sq, this.builder.tool, false);
      if (updated) {
        this.builder.state = updated;
        this.builder.shareFeedback = '';
        this._renderAll();
      }
    } else if (this.mode === 'solver' && this.solver.editBoardMode && !this.solver.running) {
      const st = cloneState(this._getSolverBaseState());
      if (this.solver.editTool === 'erase') {
        st.squares[sq] = EMPTY;
      } else {
        const piece = makePiece(this.solver.editColor, this.solver.editTool);
        st.squares[sq] = st.squares[sq] === piece ? EMPTY : piece;
      }
      refreshStateMetadata(st, { resetInitialKings: true, resetCounts: true });
      this.solver.customBoardOverride = st;
      this.solver.result = null;
      // Smooth UX: after placing White King, auto-select Queen for rapid placement
      if (this.solver.editColor === WHITE && this.solver.editTool === KING) {
        if (countPieces(st).wKings >= 1) this.solver.editTool = QUEEN;
      }
      this._renderAll();
    }
  }

  _handleBoardRightClick(sq) {
    if (this.mode === 'sandbox' && this.sandbox.editMode) {
      const st = cloneState(this._getSandboxState());
      st.squares[sq] = EMPTY;
      refreshStateMetadata(st, { resetInitialKings: true, resetCounts: true });
      this._sandboxResetHistory(st);
      this._renderAll();
    } else if (this.mode === 'campaign' && this.campaign.phase === 'deploy') {
      this._campaignDeployClick(sq, true);
    } else if (this.mode === 'builder') {
      const updated = this._paintEnemySquare(this.builder.state, sq, 'erase', true);
      if (updated) {
        this.builder.state = updated;
        this._renderAll();
      }
    } else if (this.mode === 'solver' && this.solver.editBoardMode && !this.solver.running) {
      const st = cloneState(this._getSolverBaseState());
      st.squares[sq] = EMPTY;
      refreshStateMetadata(st, { resetInitialKings: true, resetCounts: true });
      this.solver.customBoardOverride = st;
      this.solver.result = null;
      this._renderAll();
    }
  }

  async _handleHumanMoveClick(sq, state, holder, onMoveSelected) {
    const matching = holder.legalMovesForSelected.filter((m) => m.to === sq);
    if (matching.length > 0) {
      let chosen = matching[0];
      if (matching.length > 1 && matching[0].promotion) {
        const promoType = await this.boardView.askPromotion(state.turn);
        if (!promoType) return;
        chosen = matching.find((m) => m.promotion === promoType) || matching[0];
      }
      onMoveSelected(chosen);
      return;
    }

    if (holder.selectedSq === sq) {
      holder.selectedSq = -1;
      holder.legalMovesForSelected = [];
      this._renderStage();
      return;
    }

    const piece = state.squares[sq];
    if (pieceColor(piece) === state.turn) {
      const allLegal = generateLegalMoves(state);
      const pieceMoves = allLegal.filter((m) => m.from === sq);
      holder.selectedSq = sq;
      holder.legalMovesForSelected = pieceMoves;
      this._renderStage();
    } else {
      holder.selectedSq = -1;
      holder.legalMovesForSelected = [];
      this._renderStage();
    }
  }

  /* ============================ TRANSPORT CONTROLS ============================ */

  _transportTogglePlay() {
    if (this.mode === 'sandbox') {
      if (this.sandbox.editMode) return;
      if (this.sandbox.isPlaying) {
        this.sandbox.isPlaying = false;
        this._clearTimers();
        this._invalidatePendingAI();
        this._renderAll();
        return;
      }

      this.sandbox.isPlaying = true;
      this._renderStage();

      const replayForward = () => {
        if (this.mode !== 'sandbox' || !this.sandbox.isPlaying) return;
        if (this.sandbox.historyIndex < this.sandbox.history.length - 1) {
          this.sandbox.historyIndex++;
          this._renderAll();
          this.playTimer = setTimeout(replayForward, this.speedDelayMs);
        } else {
          const st = this._getSandboxState();
          if (getGameOutcome(st)) {
            this.sandbox.isPlaying = false;
            this._renderAll();
            return;
          }
          if (this._isSandboxBotTurn(st)) {
            this._maybeTriggerSandboxBot(false);
          } else {
            this.sandbox.isPlaying = false;
            this._renderAll();
          }
        }
      };

      if (this.sandbox.historyIndex < this.sandbox.history.length - 1) {
        this.playTimer = setTimeout(replayForward, this.speedDelayMs);
      } else {
        this._maybeTriggerSandboxBot(false);
      }
    } else if (this.mode === 'campaign' && this.campaign.phase === 'walkthrough') {
      this._campaignToggleWalkthroughPlay();
    } else if (this.mode === 'solver' && this.solver.replayActive) {
      if (this.solver.replayPlaying) {
        this.solver.replayPlaying = false;
        this._clearTimers();
        this._renderStage();
      } else {
        if (this.solver.replayIndex >= this.solver.replayHistory.length - 1) {
          this.solver.replayIndex = 0;
        }
        this.solver.replayPlaying = true;
        this._renderStage();
        this._solverAdvanceReplayLoop();
      }
    }
  }

  _transportStep(delta) {
    this._clearTimers();
    this._invalidatePendingAI();

    if (this.mode === 'sandbox') {
      this.sandbox.isPlaying = false;
      if (delta < 0) {
        this._sandboxJumpToPly(this.sandbox.historyIndex - 1);
      } else if (this.sandbox.historyIndex < this.sandbox.history.length - 1) {
        this._sandboxJumpToPly(this.sandbox.historyIndex + 1);
      } else {
        this._maybeTriggerSandboxBot(true);
      }
    } else if (this.mode === 'campaign') {
      if (this.campaign.phase === 'walkthrough') {
        this.campaign.walkthroughPlaying = false;
        this._campaignStepWalkthrough(delta);
      } else if (this.campaign.phase === 'play' || this.campaign.phase === 'finished') {
        this._campaignJumpToPly(this.campaign.historyIndex + delta);
      }
    } else if (this.mode === 'solver' && this.solver.replayActive) {
      this.solver.replayPlaying = false;
      const maxIdx = this.solver.replayHistory.length - 1;
      this.solver.replayIndex = Math.max(0, Math.min(maxIdx, this.solver.replayIndex + delta));
      this._renderStage();
    }
  }

  _transportJump(where) {
    this._clearTimers();
    this._invalidatePendingAI();

    if (this.mode === 'sandbox') {
      this.sandbox.isPlaying = false;
      this._sandboxJumpToPly(where === 'start' ? 0 : this.sandbox.history.length - 1);
    } else if (this.mode === 'campaign') {
      if (this.campaign.phase === 'walkthrough' && this.campaign.walkthrough) {
        this.campaign.walkthroughPlaying = false;
        this.campaign.walkthroughStep =
          where === 'start' ? 0 : this.campaign.walkthrough.steps.length - 1;
        this._renderAll();
      } else if (this.campaign.history.length > 0) {
        this._campaignJumpToPly(where === 'start' ? 0 : this.campaign.history.length - 1);
      }
    } else if (this.mode === 'solver' && this.solver.replayActive) {
      this.solver.replayPlaying = false;
      this.solver.replayIndex = where === 'start' ? 0 : this.solver.replayHistory.length - 1;
      this._renderStage();
    }
  }

  _transportReset() {
    if (this.mode === 'sandbox') {
      if (this.sandbox.presetId !== 'custom') {
        this._sandboxSelectPreset(this.sandbox.presetId);
      } else {
        this._sandboxJumpToPly(0);
        this.sandbox.history = [this.sandbox.history[0]];
        this._renderAll();
      }
    } else if (this.mode === 'campaign') {
      this._campaignRetryDeploy();
    } else if (this.mode === 'solver' && this.solver.replayActive) {
      this._transportJump('start');
    } else if (this.mode === 'builder') {
      this._builderClearEnemies();
    }
  }

  /* ============================ RENDERING ============================ */

  _updateHeaderStatus() {
    const busy = this.aiBusy || this.solver.running;
    this.els.statusDot.classList.toggle('busy', busy);
    if (this.solver.running) {
      const p = this.solver.progress;
      this.els.statusText.textContent = p
        ? `Solver Worker · Budget ${p.currentBudget} (${p.simulationsRun}/${p.maxSimulations})`
        : 'Solver Worker Active';
    } else if (this.aiBusy) {
      this.els.statusText.textContent = 'AI Worker Thinking…';
    } else {
      this.els.statusText.textContent = 'Workers Ready';
    }
  }

  _renderStage() {
    let state;
    let score = 0;
    let mateIn = null;
    let lastMove = null;
    let selectedSq = -1;
    let legalTargets = [];
    let deployRows = null;
    let highlightSquares = null;
    let arrow = null;
    let title = 'Tactical Sandbox';
    let bannerText = '';
    let bannerClass = '';
    let isPlayingNow = false;
    let canTransport = true;

    if (this.mode === 'sandbox') {
      const entry = this.sandbox.history[this.sandbox.historyIndex];
      state = entry.state;
      score = entry.score;
      mateIn = entry.mateIn;
      lastMove = entry.move;
      selectedSq = this.sandbox.selectedSq;
      legalTargets = this.sandbox.legalMovesForSelected.map((m) => m.to);
      isPlayingNow = this.sandbox.isPlaying;
      title = this.sandbox.editMode ? 'Sandbox · Army Editor' : 'Sandbox & Bot Simulation';

      const outcome = this.sandbox.editMode ? null : getGameOutcome(state);
      if (this.sandbox.editMode) {
        bannerText = 'Edit Mode Active — Click or drag pieces on the board, then click "Done Editing".';
        bannerClass = 'info';
      } else if (outcome) {
        bannerText = outcome.label;
        bannerClass = outcome.winner === WHITE ? 'win' : outcome.winner === 0 ? 'draw' : 'loss';
      } else if (isStandardKingMode(state) && isKingInCheck(state, state.turn)) {
        bannerText = `${state.turn === WHITE ? 'White' : 'Black'} King is in Check!`;
        bannerClass = 'loss';
      } else if (this.sandbox.whiteController === 'bot' && this.sandbox.blackController === 'bot') {
        bannerText = this.sandbox.isPlaying
          ? 'Bot vs. Bot simulation running — use Pause or Speed Delay anytime.'
          : 'Bot vs. Bot ready — press ▶ Play or Step Forward to watch.';
        bannerClass = 'neutral';
      } else {
        const turnName = state.turn === WHITE ? 'White' : 'Black';
        const isBot = this._isSandboxBotTurn(state);
        bannerText = isBot
          ? `${turnName} Bot is thinking…`
          : `Ready — Click or drag a ${turnName} piece to move.`;
        bannerClass = 'neutral';
      }
    } else if (this.mode === 'campaign') {
      const { level, phase } = this.campaign;
      title = level.isCustom ? `★ ${level.title}` : `Level ${level.number}: ${level.title}`;

      if (phase === 'deploy') {
        state = this.campaign.deployState;
        score = evaluatePosition(state);
        deployRows = getLevelDeploymentRows(level);
        canTransport = false;
        bannerText =
          this.campaign.sharedBanner ||
          `Deployment Phase — Max ${level.budget} pts (Recommended Par: ${level.recommendedPoints} pts). Place King (0 pts) & units in bottom 2 rows.`;
        bannerClass = 'info';
      } else if (phase === 'walkthrough' && this.campaign.walkthrough) {
        const wt = this.campaign.walkthrough;
        const step = wt.steps[this.campaign.walkthroughStep] || wt.steps[0];
        state = step.state;
        score = step.evalAfter;
        mateIn = step.mateIn;
        lastMove = step.move;
        isPlayingNow = this.campaign.walkthroughPlaying;
        if (this.campaign.walkthroughStep === 0) {
          deployRows = getLevelDeploymentRows(level);
          highlightSquares = wt.allocation.map((a) => a.sq);
          bannerText = `Solution Setup (Par ${wt.budgetUsed} pts) — Step through with Next ▶ to inspect move annotations.`;
          bannerClass = 'info';
        } else {
          arrow = step.move ? { from: step.move.from, to: step.move.to } : null;
          const out = getGameOutcome(state);
          bannerText = out
            ? `Walkthrough Complete: ${out.label}`
            : `Walkthrough Step ${this.campaign.walkthroughStep} / ${wt.steps.length - 1} · ${step.san}`;
          bannerClass = out ? 'win' : 'info';
        }
      } else {
        const entry = this.campaign.history[this.campaign.historyIndex];
        state = entry.state;
        score = entry.score;
        mateIn = entry.mateIn;
        lastMove = entry.move;
        selectedSq = this.campaign.selectedSq;
        legalTargets = this.campaign.legalMovesForSelected.map((m) => m.to);
        const out = this.campaign.lastOutcome || getGameOutcome(state);
        if (out) {
          bannerText = out.label;
          bannerClass = out.winner === WHITE ? 'win' : out.winner === 0 ? 'draw' : 'loss';
        } else if (isStandardKingMode(state) && isKingInCheck(state, state.turn)) {
          bannerText = `${state.turn === WHITE ? 'White' : 'Black'} King is in Check!`;
          bannerClass = 'loss';
        } else {
          bannerText =
            state.turn === WHITE
              ? 'Battle in progress — Click or drag a White piece to move.'
              : 'Enemy Bot is thinking…';
          bannerClass = 'neutral';
        }
      }
    } else if (this.mode === 'solver') {
      if (this.solver.replayActive && this.solver.replayHistory.length > 0) {
        const entry = this.solver.replayHistory[this.solver.replayIndex];
        state = entry.state;
        score = entry.score;
        mateIn = entry.mateIn;
        lastMove = entry.move;
        arrow = entry.move ? { from: entry.move.from, to: entry.move.to } : null;
        isPlayingNow = this.solver.replayPlaying;
        title = `Solver Replay · ${this.solver.result?.minPoints ?? this.solver.result?.bestCloseAttempt?.budget ?? '?'} pts`;
        const out = getGameOutcome(state);
        bannerText = out
          ? `Replay Finished: ${out.label}`
          : `Watching Solver Replay — Turn ${this.solver.replayIndex} / ${
              this.solver.replayHistory.length - 1
            }${entry.san ? ` (${entry.san})` : ''}`;
        bannerClass = out ? (out.winner === WHITE ? 'win' : out.winner === 0 ? 'draw' : 'loss') : 'info';
      } else {
        state = this._getSolverBaseState();
        score = evaluatePosition(state);
        deployRows = getLevelDeploymentRows(state);
        canTransport = false;
        title = this.solver.editBoardMode
          ? `Solver Lab · Place ${this.solver.editColor === WHITE ? 'Your White Units' : 'Enemy Black Units'}`
          : 'Min-Points Solver Lab';
        bannerText = this.solver.running
          ? 'Web Worker is simulating in the background — UI remains fully responsive.'
          : this.solver.editBoardMode
          ? 'Click any square to place pieces, drag pieces to specific squares, or right-click to remove. Then test your exact placement or run the Min-Points Solver!'
          : 'Click "Place Units" to position your own White pieces at exact squares, or run the auto-solver upward from budget 1.';
        bannerClass = 'info';
      }
    } else if (this.mode === 'builder') {
      state = this.builder.state;
      score = evaluatePosition(state);
      deployRows = getLevelDeploymentRows(state);
      canTransport = false;
      title = `Level Builder · ${this.builder.draft.title || 'Untitled'}`;
      bannerText =
        'Paint or drag Black enemy pieces above the teal zone. The bottom 2 rows are reserved for player deployment.';
      bannerClass = 'info';
    }

    this.els.stageTitle.textContent = title;
    this.els.stageDimBadge.textContent = `${state.rows}×${state.cols} · Turn ${state.ply}/${state.maxPlies}`;
    this.els.stageTurnBadge.textContent = state.turn === WHITE ? 'White to Move' : 'Black to Move';

    // Always keep banner slot visible at fixed height so Check / Win / Draw never shifts the board!
    this.els.stageBanner.textContent = bannerText || 'Ready.';
    this.els.stageBanner.className = `game-banner ${bannerClass || 'neutral'}`;

    this.els.btnPlay.textContent = isPlayingNow ? '⏸ Pause' : '▶ Play';
    this.els.btnStart.disabled = !canTransport;
    this.els.btnPrev.disabled = !canTransport;
    this.els.btnPlay.disabled = !canTransport;
    this.els.btnNext.disabled = !canTransport;
    this.els.btnEnd.disabled = !canTransport;

    this.evalBar.update(score, mateIn, this.flipped);

    const draggableSquares = [];
    for (let sq = 0; sq < state.squares.length; sq++) {
      if (state.squares[sq] !== EMPTY && this._getBoardDragInfo(sq).allowed) {
        draggableSquares.push(sq);
      }
    }

    this.boardView.render(state, {
      flipped: this.flipped,
      selectedSq,
      legalTargets,
      draggableSquares,
      lastMove,
      deployRows,
      highlightSquares,
      arrow,
    });
  }

  _renderPanel() {
    if (this.mode === 'sandbox') {
      this.sandboxPanel.render({
        state: this._getSandboxState(),
        presetId: this.sandbox.presetId,
        editMode: this.sandbox.editMode,
        editorColor: this.sandbox.editorColor,
        editorTool: this.sandbox.editorTool,
        whiteController: this.sandbox.whiteController,
        blackController: this.sandbox.blackController,
        whiteDepth: this.sandbox.whiteDepth,
        blackDepth: this.sandbox.blackDepth,
        timeLimitMs: this.sandbox.timeLimitMs,
        nodeLimit: this.sandbox.nodeLimit,
        telemetry: this.sandbox.telemetry,
        history: this.sandbox.history,
        historyIndex: this.sandbox.historyIndex,
      });
    } else if (this.mode === 'campaign') {
      const curState =
        this.campaign.phase === 'deploy'
          ? this.campaign.deployState
          : this.campaign.phase === 'walkthrough' && this.campaign.walkthrough
          ? this.campaign.walkthrough.steps[this.campaign.walkthroughStep].state
          : this.campaign.history[this.campaign.historyIndex]?.state || this.campaign.deployState;

      this.campaignPanel.render({
        level: this.campaign.level,
        savedCustomLevels: this.savedCustomLevels,
        clearedLevels: this.campaign.clearedLevels,
        parStars: this.campaign.parStars,
        phase: this.campaign.phase,
        state: curState,
        selectedTool: this.campaign.selectedBuyTool,
        deployedCost: this.campaign.deployedCost,
        history: this.campaign.history,
        historyIndex: this.campaign.historyIndex,
        attemptUnlocked: this.campaign.unlockedLevels.has(this.campaign.level.id),
        lastOutcome: this.campaign.lastOutcome,
        walkthrough: this.campaign.walkthrough,
        walkthroughStep: this.campaign.walkthroughStep,
        walkthroughPlaying: this.campaign.walkthroughPlaying,
      });
    } else if (this.mode === 'solver') {
      const meta = this._getSolverScenarioMeta();
      this.solverPanel.render({
        scenarioId: this.solver.scenarioId,
        sandboxState: this._getSandboxState(),
        activeBaseState: this._getSolverBaseState(),
        savedCustomLevels: this.savedCustomLevels,
        referencePar: meta.par,
        editBoardMode: this.solver.editBoardMode,
        editColor: this.solver.editColor,
        editTool: this.solver.editTool,
        keepPinnedWhite: this.solver.keepPinnedWhite,
        target: this.solver.target,
        allowWinForDraw: this.solver.allowWinForDraw,
        startBudget: this.solver.startBudget,
        maxBudget: this.solver.maxBudget,
        maxSimulations: this.solver.maxSimulations,
        depth: this.solver.depth,
        maxPlies: this.solver.maxPlies,
        includeKing: this.solver.includeKing,
        allowedPieces: this.solver.allowedPieces,
        allowedStyles: this.solver.allowedStyles,
        running: this.solver.running,
        progress: this.solver.progress,
        result: this.solver.result,
        replayActive: this.solver.replayActive,
      });
    } else if (this.mode === 'builder') {
      this.builderPanel.render({
        draft: this.builder.draft,
        state: this.builder.state,
        tool: this.builder.tool,
        savedLevels: this.savedCustomLevels,
        shareFeedback: this.builder.shareFeedback,
        importError: this.builder.importError,
      });
    }
  }

  _renderAll() {
    this._updateHeaderStatus();
    this._renderStage();
    this._renderPanel();
  }
}

function requestIdToKey(id) {
  return id;
}

window.addEventListener('DOMContentLoaded', () => {
  window.__TCSS_APP__ = new TacticalChessApp();
});
