import { addDays } from './dates';
import { createInboxList } from './selectors';
import type { AppData, Task, TaskList } from '../types';
import { DATA_VERSION, INBOX_ID } from '../types';

/**
 * A small, realistic starter set shown only when the user explicitly asks for it.
 * Dates are relative to `today` so the demo always looks current.
 * Subtasks are real task elements with parentId pointing at their parent.
 */
export function createSampleData(today: string, now: Date = new Date()): AppData {
  const stamp = (offsetMinutes: number) =>
    new Date(now.getTime() - offsetMinutes * 60_000).toISOString();

  const inbox = createInboxList(stamp(600));

  const lists: TaskList[] = [
    inbox,
    {
      id: 'list-work',
      name: 'Work',
      createdAt: stamp(500),
      updatedAt: stamp(500),
    },
    {
      id: 'list-personal',
      name: 'Personal',
      createdAt: stamp(490),
      updatedAt: stamp(490),
    },
  ];

  function rootTask(
    task: Omit<Task, 'parentId' | 'tags' | 'description' | 'dueDate' | 'completedAt'> & {
      description?: string;
      tags?: string[];
      dueDate?: string | null;
      completedAt?: string | null;
    },
  ): Task {
    return {
      description: '',
      tags: [],
      dueDate: null,
      completedAt: null,
      ...task,
      parentId: null,
    };
  }

  function step(
    id: string,
    parentId: string,
    listId: string,
    title: string,
    order: number,
    createdOffset: number,
    completedOffset: number | null = null,
  ): Task {
    const status = completedOffset === null ? 'todo' : 'done';
    return {
      id,
      title,
      description: '',
      tags: [],
      dueDate: null,
      listId,
      parentId,
      status,
      completedAt: completedOffset === null ? null : stamp(completedOffset),
      createdAt: stamp(createdOffset),
      updatedAt: stamp(completedOffset ?? createdOffset),
      order,
    };
  }

  const tasks: Task[] = [
    rootTask({
      id: 'sample-review-brief',
      title: 'Review project brief',
      description: 'Skim the brief and leave comments before the afternoon check-in.',
      tags: ['work', 'focus'],
      dueDate: today,
      listId: INBOX_ID,
      status: 'todo',
      createdAt: stamp(95),
      updatedAt: stamp(95),
      order: 9,
    }),
    step(
      'sample-step-read-summary',
      'sample-review-brief',
      INBOX_ID,
      'Read the executive summary',
      1,
      94,
      40,
    ),
    step(
      'sample-step-leave-comments',
      'sample-review-brief',
      INBOX_ID,
      'Leave comments on the timeline',
      2,
      94,
    ),
    rootTask({
      id: 'sample-dentist',
      title: 'Book dentist appointment',
      description: 'Ask about a morning slot next week.',
      tags: ['health'],
      listId: INBOX_ID,
      status: 'todo',
      createdAt: stamp(80),
      updatedAt: stamp(80),
      order: 8,
    }),
    rootTask({
      id: 'sample-groceries',
      title: 'Buy groceries',
      description: 'Milk, eggs, spinach, coffee beans, and something for dinner.',
      tags: ['errands'],
      dueDate: addDays(today, 1),
      listId: INBOX_ID,
      status: 'todo',
      createdAt: stamp(65),
      updatedAt: stamp(65),
      order: 7,
    }),
    step(
      'sample-step-pantry',
      'sample-groceries',
      INBOX_ID,
      "Check what's already in the pantry",
      1,
      64,
    ),
    step('sample-step-dinner', 'sample-groceries', INBOX_ID, 'Pick a dinner recipe', 2, 64),
    rootTask({
      id: 'sample-demo',
      title: 'Prepare sprint demo',
      description: 'Pick three highlights and rehearse the walkthrough once.',
      tags: ['work', 'focus'],
      dueDate: addDays(today, 2),
      listId: 'list-work',
      status: 'doing',
      createdAt: stamp(300),
      updatedAt: stamp(300),
      order: 6,
    }),
    rootTask({
      id: 'sample-feedback',
      title: 'Reply to design feedback',
      tags: ['work'],
      dueDate: today,
      listId: 'list-work',
      status: 'doing',
      createdAt: stamp(250),
      updatedAt: stamp(250),
      order: 5,
    }),
    rootTask({
      id: 'sample-hike',
      title: 'Plan weekend hike',
      description: 'Check the trail map and pick a spot for lunch.',
      tags: ['personal', 'weekend'],
      dueDate: addDays(today, 4),
      listId: 'list-personal',
      status: 'todo',
      createdAt: stamp(180),
      updatedAt: stamp(180),
      order: 4,
    }),
    rootTask({
      id: 'sample-call-mom',
      title: 'Call Mom',
      tags: ['personal'],
      dueDate: today,
      listId: 'list-personal',
      status: 'todo',
      createdAt: stamp(120),
      updatedAt: stamp(120),
      order: 3,
    }),
    rootTask({
      id: 'sample-water-plants',
      title: 'Water the plants',
      tags: ['home'],
      listId: 'list-personal',
      status: 'todo',
      createdAt: stamp(110),
      updatedAt: stamp(110),
      order: 2,
    }),
    rootTask({
      id: 'sample-portfolio',
      title: 'Update portfolio site',
      description: 'Add the two latest case studies.',
      tags: ['personal'],
      dueDate: addDays(today, -2),
      listId: 'list-personal',
      status: 'done',
      completedAt: stamp(60 * 26),
      createdAt: stamp(400),
      updatedAt: stamp(60 * 26),
      order: 1,
    }),
    step(
      'sample-step-case-study',
      'sample-portfolio',
      'list-personal',
      'Add the design system case study',
      1,
      420,
      60 * 27,
    ),
    step(
      'sample-step-about-page',
      'sample-portfolio',
      'list-personal',
      'Refresh the About page',
      2,
      420,
      60 * 26,
    ),
  ];

  return { version: DATA_VERSION, lists, tasks };
}
