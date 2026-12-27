export const LIMITS = {
  taskTitle: 500,
  taskDescription: 10_000,
  tagLength: 32,
  tagsPerTask: 20,
  /** Limits kept for validating legacy (version 1) embedded subtask backups. */
  subtaskTitle: 300,
  subtasksPerTask: 50,
  listName: 80,
  lists: 200,
  tasks: 10_000,
  backupBytes: 5 * 1024 * 1024,
} as const;

/** Maximum number of nested levels below a root task (root = 0, first subtask = 1). */
export const MAX_SUBTASK_DEPTH = 5;

export const DB_NAME = 'tasks-ui';
export const DB_VERSION = 1;
export const STORE_NAME = 'state';
export const STORAGE_KEY = 'app-data';
export const BROADCAST_CHANNEL = 'tasks-ui-sync';

export const INBOX_DEFAULT_NAME = 'Inbox';
