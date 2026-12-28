import type { TodoistOpenTarget } from '../../shared/types.ts';

export function getTodoistTaskUrl(taskId: string, target: TodoistOpenTarget): string {
  const encoded = encodeURIComponent(taskId);
  return target === 'desktop'
    ? `todoist://task?id=${encoded}`
    : `https://app.todoist.com/app/task/${encoded}`;
}

export function openTodoistTask(taskId: string, target: TodoistOpenTarget): void {
  const url = getTodoistTaskUrl(taskId, target);
  if (target === 'web') {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  const a = document.createElement('a');
  a.href = url;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
