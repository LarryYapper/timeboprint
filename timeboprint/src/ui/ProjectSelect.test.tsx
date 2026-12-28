import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProjectSelect } from './ProjectSelect';
import type { TodoistProjectDTO } from '../../shared/types.ts';
import { DEFAULT_SETTINGS } from '../constants';
import { usePlanner } from '../store/usePlanner';

const PROJECTS: TodoistProjectDTO[] = [
  { id: 'p-inbox', name: 'Inbox', color: '#808080', isInboxProject: true },
  { id: 'p-alpha', name: 'Alpha', color: '#4073ff' },
  { id: 'p-work', name: 'Work', color: '#299438' },
  { id: 'p-zebra', name: 'Zebra', color: '#db4035' },
];

beforeEach(() => {
  localStorage.clear();
  usePlanner.setState({ settings: { ...DEFAULT_SETTINGS, language: 'en' } });
});

describe('ProjectSelect', () => {
  it('promotes the most frequently selected projects and sorts both Frequent and All projects alphabetically', async () => {
    let selected = '';
    const { rerender } = render(
      <ProjectSelect
        projects={PROJECTS}
        value={selected}
        onChange={(id) => { selected = id; }}
        ariaLabel="Filter by project"
        includeAllOption
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Filter by project' }));
    await userEvent.click(screen.getByRole('option', { name: 'Zebra' }));
    expect(selected).toBe('p-zebra');

    rerender(
      <ProjectSelect
        projects={PROJECTS}
        value={selected}
        onChange={(id) => { selected = id; }}
        ariaLabel="Filter by project"
        includeAllOption
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Filter by project' }));
    await userEvent.click(screen.getByRole('option', { name: 'Work' }));
    await userEvent.click(screen.getByRole('button', { name: 'Filter by project' }));
    await userEvent.click(screen.getByRole('option', { name: 'Zebra' }));

    // Reopen: Frequent is alphabetical (Work, Zebra) and All projects is alphabetical (Alpha, Inbox)
    await userEvent.click(screen.getByRole('button', { name: 'Filter by project' }));
    expect(screen.getByText('Frequent')).toBeInTheDocument();
    const options = screen.getAllByRole('option').map((el) => el.textContent?.replace('✓', '').trim());
    expect(options).toEqual(['All projects', 'Work', 'Zebra', 'Alpha', 'Inbox']);
  });

  it('caps Frequent at 5 projects and puts overflow alphabetically in All projects', async () => {
    const many: TodoistProjectDTO[] = [
      { id: 'p1', name: 'Zeta', color: '#111' },
      { id: 'p2', name: 'Alpha', color: '#111' },
      { id: 'p3', name: 'Delta', color: '#111' },
      { id: 'p4', name: 'Beta', color: '#111' },
      { id: 'p5', name: 'Epsilon', color: '#111' },
      { id: 'p6', name: 'Gamma', color: '#111' },
    ];
    localStorage.setItem(
      'timeboprint:project-usage',
      JSON.stringify({ p1: 10, p2: 8, p3: 6, p4: 4, p5: 2, p6: 1 }),
    );

    render(
      <ProjectSelect
        projects={many}
        value=""
        onChange={() => {}}
        ariaLabel="Filter by project"
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Filter by project' }));
    const options = screen.getAllByRole('option').map((el) => el.textContent?.replace('✓', '').trim());
    // Top 5 (Zeta, Alpha, Delta, Beta, Epsilon) sorted alphabetically, then Gamma in All projects
    expect(options).toEqual(['Alpha', 'Beta', 'Delta', 'Epsilon', 'Zeta', 'Gamma']);
  });
});
