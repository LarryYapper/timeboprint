import { parseTaskText } from '../core/taskText';

export function TaskTitle({ content }: { content: string }) {
  const segments = parseTaskText(content);
  if (segments.length === 0) return <>{content}</>;

  return (
    <>
      {segments.map((seg, i) =>
        seg.type === 'link' ? (
          <a
            key={i}
            href={seg.href}
            target="_blank"
            rel="noopener noreferrer"
            className="task-link"
            title={seg.href}
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {seg.label}
          </a>
        ) : (
          <span key={i}>{seg.text}</span>
        ),
      )}
    </>
  );
}
