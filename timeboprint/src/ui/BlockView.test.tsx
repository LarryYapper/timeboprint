import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Planner } from './Planner';
import { usePlanner, resetStoreTimersForTest } from '../store/usePlanner';
import { api } from '../api/client';
import { DEFAULT_SETTINGS } from '../constants';

beforeEach(() => {
  resetStoreTimersForTest();
  vi.restoreAllMocks();
  vi.spyOn(api, 'saveDay').mockImplementation(async (d) => d);
  vi.spyOn(api, 'closeTodoistTask').mockResolvedValue({ ok: true });
  usePlanner.setState({
    doc: {
      date: '2026-06-03',
      startHour: 6,
      endHour: 23,
      title: 'Timeboxing',
      quote: 'q',
      blocks: [
        { id: 'm1', label: 'Focus', startMin: 540, endMin: 600, color: '#df4a33', source: 'manual' },
        { id: 'cal1', label: 'Standup', startMin: 600, endMin: 630, color: '#2563eb', source: 'calendar', sourceId: 'cal1' },
        { id: 'td:task-7', label: 'Todoist task', startMin: 660, endMin: 690, color: '#4f8c52', source: 'todoist', sourceId: 'task-7' },
      ],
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
    selectedId: null,
  });
});

describe('BlockView interactions', () => {
  it('clicking a block selects it, highlights with .is-selected + .blocks--has-selection, and renders floating action bar', async () => {
    const { container } = render(<Planner />);
    const block = container.querySelector('.block') as HTMLElement;
    await userEvent.click(block);
    expect(usePlanner.getState().selectedId).toBe('m1');
    expect(block.classList.contains('is-selected')).toBe(true);
    expect(container.querySelector('.blocks--has-selection')).toBeInTheDocument();
    expect(container.querySelector('.block-bar')).toBeInTheDocument();
  });

  it('allows hiding a read-only calendar block for the day without deleting other blocks', async () => {
    const { container } = render(<Planner />);
    const calBlock = container.querySelector('.block--calendar') as HTMLElement;
    await userEvent.click(calBlock);
    expect(usePlanner.getState().selectedId).toBe('cal1');

    await userEvent.click(screen.getByLabelText('Hide Standup'));
    expect(usePlanner.getState().doc!.hiddenCalendarEventIds).toEqual(['cal1']);
    expect(usePlanner.getState().doc!.blocks.map((b) => b.id)).toEqual(['m1', 'td:task-7']);
  });

  it('completes a selected Todoist block from the floating action bar', async () => {
    const { container } = render(<Planner />);
    const blocks = container.querySelectorAll('.block');
    await userEvent.click(blocks[2] as HTMLElement);

    expect(screen.getByLabelText('Complete Todoist task')).toBeInTheDocument();
    expect(screen.getByLabelText('Open Todoist task in Todoist')).toBeInTheDocument();
    expect(screen.getByLabelText('Unschedule Todoist task')).toBeInTheDocument();
    expect(screen.getByLabelText('Reschedule Todoist task')).toBeInTheDocument();
    expect(screen.getByLabelText('Hide Todoist task')).toBeInTheDocument();

    await userEvent.click(screen.getByLabelText('Complete Todoist task'));
    expect(api.closeTodoistTask).toHaveBeenCalledWith('task-7');
    const completedBlock = usePlanner.getState().doc!.blocks.find((b) => b.sourceId === 'task-7');
    expect(completedBlock).toBeDefined();
    expect(completedBlock?.completed).toBe(true);
  });

  it('nudges and resizes a selected block from the mobile move controls in the action bar', async () => {
    const { container } = render(<Planner />);
    const blocks = container.querySelectorAll('.block');
    await userEvent.click(blocks[0] as HTMLElement); // m1: 09:00-10:00

    await userEvent.click(screen.getByLabelText('Move 15 minutes later'));
    expect(usePlanner.getState().doc!.blocks.find((b) => b.id === 'm1')).toMatchObject({
      startMin: 9 * 60 + 15,
      endMin: 10 * 60 + 15,
    });

    await userEvent.click(screen.getByLabelText('Extend by 15 minutes'));
    expect(usePlanner.getState().doc!.blocks.find((b) => b.id === 'm1')).toMatchObject({
      startMin: 9 * 60 + 15,
      endMin: 10 * 60 + 30,
    });
  });

  it('double-clicking a Todoist block opens it in Todoist Desktop or Web per settings', () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const promptSpy = vi.spyOn(window, 'prompt').mockReturnValue('Renamed');

    const { container } = render(<Planner />);
    const blocks = container.querySelectorAll('.block');
    const tdBlock = blocks[2] as HTMLElement;

    fireEvent.doubleClick(tdBlock);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(promptSpy).not.toHaveBeenCalled();

    act(() => {
      usePlanner.setState({ settings: { ...DEFAULT_SETTINGS, todoistOpenTarget: 'web' } });
    });
    fireEvent.doubleClick(tdBlock);
    expect(openSpy).toHaveBeenCalledWith(
      'https://app.todoist.com/app/task/task-7',
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('marks 7.5-minute half-quarter blocks with .block__label-box--narrow and omits it on wider blocks', () => {
    act(() => {
      usePlanner.setState({
        doc: {
          ...usePlanner.getState().doc!,
          blocks: [
            { id: 'half', label: 'Quick ping', startMin: 540, endMin: 547.5, color: '#df4a33', source: 'todoist', sourceId: 't-half' },
            { id: 'full', label: 'Longer block', startMin: 600, endMin: 630, color: '#4f8c52', source: 'manual' },
          ],
        },
      });
    });

    const { container } = render(<Planner />);
    const halfBox = container.querySelector('.block__label-box--narrow');
    expect(halfBox).not.toBeNull();
    expect(halfBox?.textContent).toContain('Quick ping');

    const boxes = container.querySelectorAll('.block__label-box');
    expect(boxes).toHaveLength(2);
    expect(boxes[1].classList.contains('block__label-box--narrow')).toBe(false);
  });

  it('promotes an existing manual block to Todoist ex-post from its action bar', async () => {
    const createSpy = vi.spyOn(api, 'createTodoistTask').mockResolvedValue({
      task: {
        id: 'td-promoted',
        content: 'Focus',
        projectId: 'p-inbox',
        projectName: 'Inbox',
        projectColor: '#808080',
        priority: 2,
        dueDate: '2026-06-03',
        dueTimeMin: 540,
        hasTime: true,
        durationMin: 60,
        isRecurring: false,
        assigneeId: null,
      },
    });
    act(() => {
      usePlanner.setState({
        todoistProjects: [{ id: 'p-inbox', name: 'Inbox', color: '#808080', isInboxProject: true }],
      });
    });

    const { container } = render(<Planner />);
    const manualBlock = container.querySelector('.block') as HTMLElement;
    await userEvent.click(manualBlock);

    await userEvent.click(screen.getByLabelText('Add Focus to Todoist'));
    expect(screen.getByRole('dialog', { name: 'Add Focus to Todoist' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'P2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add to Todoist' }));

    expect(createSpy).toHaveBeenCalledWith({
      content: 'Focus',
      projectId: 'p-inbox',
      priority: 2,
      date: '2026-06-03',
      startMin: 540,
      durationMin: 60,
    });
    const promoted = usePlanner.getState().doc!.blocks.find((b) => b.sourceId === 'td-promoted');
    expect(promoted).toMatchObject({ id: 'td:td-promoted', source: 'todoist', label: 'Focus', priority: 2 });
  });
});
