import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CreateBlockDialog } from './CreateBlockDialog';
import { usePlanner, resetStoreTimersForTest } from '../store/usePlanner';
import { api } from '../api/client';
import { DEFAULT_SETTINGS } from '../constants';

beforeEach(() => {
  localStorage.clear();
  resetStoreTimersForTest();
  vi.restoreAllMocks();
  vi.spyOn(api, 'saveDay').mockImplementation(async (d) => d);
  usePlanner.setState({
    doc: {
      date: '2026-06-03',
      startHour: 6,
      endHour: 23,
      title: 'Timeboxing',
      quote: 'q',
      blocks: [],
      hiddenTodoistIds: [],
      hiddenCalendarEventIds: [],
    },
    settings: { ...DEFAULT_SETTINGS, language: 'en' },
    secretsStatus: {
      hasTodoistToken: true,
      todoistUserIdDetected: 'u1',
      hasGoogleCredentials: false,
      googleClientId: '',
      googleConnected: false,
      googleRedirectUri: 'http://localhost:5173/api/auth/google/callback',
    },
    todoistProjects: [
      { id: 'p-inbox', name: 'Inbox', color: '#808080', isInboxProject: true },
      { id: 'p-work', name: 'Work', color: '#4073ff' },
    ],
    creator: null,
    creatorPreview: null,
  });
});

describe('CreateBlockDialog (Quick Add NL bar)', () => {
  it('renders nothing while closed', () => {
    const { container } = render(<CreateBlockDialog />);
    expect(container.querySelector('.quick-add')).toBeNull();
  });

  it('defaults Add to Todoist to checked when connected, and allows unchecking for timeboxing-only blocks', async () => {
    const createSpy = vi.spyOn(api, 'createTodoistTask').mockResolvedValue({
      task: {
        id: 'td-default',
        content: 'Deep work',
        projectId: 'p-inbox',
        projectName: 'Inbox',
        projectColor: '#808080',
        priority: 4,
        dueDate: '2026-06-03',
        dueTimeMin: 15 * 60,
        hasTime: true,
        durationMin: 45,
        isRecurring: false,
        assigneeId: null,
      },
    });
    usePlanner.getState().openCreator(15 * 60);
    render(<CreateBlockDialog />);

    const checkbox = screen.getByLabelText('Add to Todoist') as HTMLInputElement;
    expect(checkbox.checked).toBe(true);

    // Unchecking creates a timeboxing-only block without calling Todoist
    await userEvent.click(checkbox);
    expect(checkbox.checked).toBe(false);

    const input = screen.getByLabelText('Quick add command') as HTMLInputElement;
    await userEvent.type(input, 'Deep work 45m');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));

    const added = usePlanner.getState().doc!.blocks.at(-1)!;
    expect(added.source).toBe('manual');
    expect(added.label).toBe('Deep work');
    expect(added.startMin).toBe(15 * 60);
    expect(added.endMin).toBe(15 * 60 + 45);
    expect(createSpy).not.toHaveBeenCalled();

    // Re-opening defaults Add to Todoist back to checked and creates the Todoist task
    act(() => {
      usePlanner.getState().openCreator(16 * 60);
    });
    const checkbox2 = (await screen.findByLabelText('Add to Todoist')) as HTMLInputElement;
    expect(checkbox2.checked).toBe(true);
    const input2 = screen.getByLabelText('Quick add command') as HTMLInputElement;
    await userEvent.type(input2, 'Deep work 45m');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({
      content: 'Deep work',
      durationMin: 45,
    }));
  });

  it('auto-enables Add to Todoist when #Project is typed and sends project + priority', async () => {
    const createSpy = vi.spyOn(api, 'createTodoistTask').mockResolvedValue({
      task: {
        id: 'td-123',
        content: 'Buy milk',
        projectId: 'p-work',
        projectName: 'Work',
        projectColor: '#4073ff',
        priority: 1,
        dueDate: '2026-06-03',
        dueTimeMin: 15 * 60,
        hasTime: true,
        durationMin: 30,
        isRecurring: false,
        assigneeId: null,
      },
    });

    usePlanner.getState().openCreator(15 * 60);
    render(<CreateBlockDialog />);

    const input = screen.getByLabelText('Quick add command') as HTMLInputElement;
    await userEvent.type(input, 'Buy milk #Work p1');

    // Escape closes autocomplete if open, or we can click Add directly
    expect((screen.getByLabelText('Add to Todoist') as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({
      content: 'Buy milk',
      projectId: 'p-work',
      priority: 1,
      durationMin: 30,
    }));
  });

  it('supports Shift+Enter batch entry advancing start time to the end of the created block', async () => {
    vi.spyOn(api, 'createTodoistTask').mockResolvedValue({
      task: {
        id: 'td-batch',
        content: 'Block A',
        projectId: 'p-inbox',
        projectName: 'Inbox',
        projectColor: '#808080',
        priority: 4,
        dueDate: '2026-06-03',
        dueTimeMin: 9 * 60,
        hasTime: true,
        durationMin: 45,
        isRecurring: false,
        assigneeId: null,
      },
    });
    usePlanner.getState().openCreator({ startMin: 9 * 60, durationMin: 30 });
    render(<CreateBlockDialog />);

    const input = screen.getByLabelText('Quick add command') as HTMLInputElement;
    await userEvent.type(input, 'Block A 45m{Shift>}{Enter}{/Shift}');

    expect(usePlanner.getState().doc!.blocks).toHaveLength(1);
    expect(usePlanner.getState().creator).toMatchObject({
      startMin: 9 * 60 + 45,
      durationMin: 30,
    });
    expect((screen.getByLabelText('Quick add command') as HTMLInputElement).value).toBe('');
  });

  it('auto-checks Add to Todoist when priority p1-p4 is typed without #project', async () => {
    const createSpy = vi.spyOn(api, 'createTodoistTask').mockResolvedValue({
      task: {
        id: 't-p3',
        content: 'Poslat Novému prezentaci',
        projectId: 'p-inbox',
        projectName: 'Inbox',
        projectColor: '#808080',
        priority: 3,
        dueDate: '2026-06-03',
        dueTimeMin: 19 * 60 + 30,
        hasTime: true,
        durationMin: 15,
        isRecurring: false,
        assigneeId: null,
      },
    });

    usePlanner.getState().openCreator({ startMin: 19 * 60 + 30, durationMin: 15 });
    render(<CreateBlockDialog />);

    const input = screen.getByLabelText('Quick add command') as HTMLInputElement;
    await userEvent.type(input, 'Poslat Novému prezentaci p3');

    expect((screen.getByLabelText('Add to Todoist') as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({
      content: 'Poslat Novému prezentaci',
      priority: 3,
      durationMin: 15,
    }));
  });

  it('cancels on backdrop click', () => {
    usePlanner.getState().openCreator(9 * 60);
    const { container } = render(<CreateBlockDialog />);
    fireEvent.mouseDown(container.querySelector('.quick-add-backdrop')!);
    expect(usePlanner.getState().creator).toBeNull();
  });
});
