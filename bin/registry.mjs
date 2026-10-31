import contextCmd from './cmd/context.mjs';
import checkCmd from './cmd/check.mjs';
import logStubCmd from './cmd/log-stub.mjs';
import logSweepCmd from './cmd/log-sweep.mjs';
import logCloseCmd from './cmd/log-close.mjs';
import contextGuardCmd from './cmd/context-guard.mjs';
import gitGuardCmd from './cmd/git-guard.mjs';
import backlogCmd from './cmd/backlog.mjs';
import recentCmd from './cmd/recent.mjs';
import curateCmd from './cmd/curate.mjs';
import searchCmd from './cmd/search.mjs';
import syncCmd from './cmd/sync.mjs';
import skillsSyncCmd from './cmd/skills-sync.mjs';
import uiCmd from './cmd/ui.mjs';
import setupCmd from './cmd/setup.mjs';
import uninstallCmd from './cmd/uninstall.mjs';

export const COMMANDS = [
  contextCmd,
  logStubCmd,
  logSweepCmd,
  logCloseCmd,
  contextGuardCmd,
  gitGuardCmd,
  checkCmd,
  backlogCmd,
  recentCmd,
  curateCmd,
  searchCmd,
  syncCmd,
  skillsSyncCmd,
  uiCmd,
  setupCmd,
  uninstallCmd,
];
