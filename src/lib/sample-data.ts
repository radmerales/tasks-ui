import { addDays } from './dates';
import { createInboxList } from './selectors';
import type { AppData, Subtask, Task, TaskList } from '../types';
import { DATA_VERSION, INBOX_ID } from '../types';

/**
 * A small, realistic starter set shown only when the user explicitly asks for it.
 * Dates are relative to `today` so the demo always looks current.
 */
export function createSampleData(today: string, now: Date = new Date()): AppData {
  const stamp = (offsetMinutes: number) => new Date(now.getTime() - offsetMinutes * 60_000).toISOString();
  const step = (
    id: string,
    title: string,
    completed = false,
    createdOffset = 90,
    completedOffset = 30,
  ): Subtask => ({
    id,
    title,
    completed,
    completedAt: completed ? stamp(completedOffset) : null,
    createdAt: stamp(createdOffset),
  });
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

  const tasks: Task[] = [
    {
      id: 'sample-review-brief',
      title: 'Review project brief',
      description: 'Skim the brief and leave comments before the afternoon check-in.',
      tags: ['work', 'focus'],
      dueDate: today,
      listId: INBOX_ID,
      completed: false,
      completedAt: null,
      createdAt: stamp(95),
      updatedAt: stamp(95),
      order: 9,
      subtasks: [
        step('sample-step-read-summary', 'Read the executive summary', true, 94, 40),
        step('sample-step-leave-comments', 'Leave comments on the timeline', false, 94),
      ],
    },
    {
      id: 'sample-dentist',
      title: 'Book dentist appointment',
      description: 'Ask about a morning slot next week.',
      tags: ['health'],
      dueDate: null,
      listId: INBOX_ID,
      completed: false,
      completedAt: null,
      createdAt: stamp(80),
      updatedAt: stamp(80),
      order: 8,
      subtasks: [],
    },
    {
      id: 'sample-groceries',
      title: 'Buy groceries',
      description: 'Milk, eggs, spinach, coffee beans, and something for dinner.',
      tags: ['errands'],
      dueDate: addDays(today, 1),
      listId: INBOX_ID,
      completed: false,
      completedAt: null,
      createdAt: stamp(65),
      updatedAt: stamp(65),
      order: 7,
      subtasks: [
        step('sample-step-pantry', "Check what's already in the pantry", false, 64),
        step('sample-step-dinner', 'Pick a dinner recipe', false, 64),
      ],
    },
    {
      id: 'sample-demo',
      title: 'Prepare sprint demo',
      description: 'Pick three highlights and rehearse the walkthrough once.',
      tags: ['work', 'focus'],
      dueDate: addDays(today, 2),
      listId: 'list-work',
      completed: false,
      completedAt: null,
      createdAt: stamp(300),
      updatedAt: stamp(300),
      order: 6,
      subtasks: [],
    },
    {
      id: 'sample-feedback',
      title: 'Reply to design feedback',
      description: '',
      tags: ['work'],
      dueDate: today,
      listId: 'list-work',
      completed: false,
      completedAt: null,
      createdAt: stamp(250),
      updatedAt: stamp(250),
      order: 5,
      subtasks: [],
    },
    {
      id: 'sample-hike',
      title: 'Plan weekend hike',
      description: 'Check the trail map and pick a spot for lunch.',
      tags: ['personal', 'weekend'],
      dueDate: addDays(today, 4),
      listId: 'list-personal',
      completed: false,
      completedAt: null,
      createdAt: stamp(180),
      updatedAt: stamp(180),
      order: 4,
      subtasks: [],
    },
    {
      id: 'sample-call-mom',
      title: 'Call Mom',
      description: '',
      tags: ['personal'],
      dueDate: today,
      listId: 'list-personal',
      completed: false,
      completedAt: null,
      createdAt: stamp(120),
      updatedAt: stamp(120),
      order: 3,
      subtasks: [],
    },
    {
      id: 'sample-water-plants',
      title: 'Water the plants',
      description: '',
      tags: ['home'],
      dueDate: null,
      listId: 'list-personal',
      completed: false,
      completedAt: null,
      createdAt: stamp(110),
      updatedAt: stamp(110),
      order: 2,
      subtasks: [],
    },
    {
      id: 'sample-portfolio',
      title: 'Update portfolio site',
      description: 'Add the two latest case studies.',
      tags: ['personal'],
      dueDate: addDays(today, -2),
      listId: 'list-personal',
      completed: true,
      completedAt: stamp(60 * 26),
      createdAt: stamp(400),
      updatedAt: stamp(60 * 26),
      order: 1,
      subtasks: [
        step('sample-step-case-study', 'Add the design system case study', true, 420, 60 * 27),
        step('sample-step-about-page', 'Refresh the About page', true, 420, 60 * 26),
      ],
    },
  ];

  return { version: DATA_VERSION, lists, tasks };
}
