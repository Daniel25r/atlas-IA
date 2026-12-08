import React from 'react';

interface MarkdownTextProps {
  content: string;
}

function renderInline(text: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|~~[^~]+~~)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(
        <code
          key={key++}
          className="px-1.5 py-0.5 rounded bg-white/10 text-[#E5987E] font-mono text-[13px]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(
        <strong key={key++} className="font-semibold text-neutral-50">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      tokens.push(
        <em key={key++} className="italic text-neutral-200">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      tokens.push(
        <del key={key++} className="line-through text-neutral-500">
          {token.slice(2, -2)}
        </del>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }
  return tokens;
}

export const MarkdownText: React.FC<MarkdownTextProps> = ({ content }) => {
  const blocks = content.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-3 text-[15px] leading-relaxed text-neutral-200">
      {blocks.map((block, bIdx) => {
        if (block.startsWith('```') && block.endsWith('```')) {
          const inner = block.slice(3, -3);
          const firstNewline = inner.indexOf('\n');
          const lang = firstNewline > -1 ? inner.slice(0, firstNewline).trim() : '';
          const code = firstNewline > -1 ? inner.slice(firstNewline + 1) : inner;

          return (
            <div key={bIdx} className="rounded-xl border border-white/10 bg-[#141414] overflow-hidden">
              {lang && (
                <div className="px-3 py-1.5 text-[11px] font-mono text-neutral-400 border-b border-white/10">
                  {lang}
                </div>
              )}
              <pre className="p-3.5 overflow-x-auto text-[13px] font-mono text-neutral-200 leading-relaxed">
                <code>{code}</code>
              </pre>
            </div>
          );
        }

        const lines = block.split('\n');
        const elements: React.ReactNode[] = [];
        let listItems: string[] = [];
        let listType: 'ul' | 'ol' | null = null;

        const flushList = (keyPrefix: string) => {
          if (listItems.length === 0 || !listType) return;
          if (listType === 'ul') {
            elements.push(
              <ul key={`${keyPrefix}-ul`} className="list-disc pl-5 space-y-1 text-neutral-200">
                {listItems.map((item, i) => (
                  <li key={i}>{renderInline(item)}</li>
                ))}
              </ul>
            );
          } else {
            elements.push(
              <ol key={`${keyPrefix}-ol`} className="list-decimal pl-5 space-y-1 text-neutral-200">
                {listItems.map((item, i) => (
                  <li key={i}>{renderInline(item)}</li>
                ))}
              </ol>
            );
          }
          listItems = [];
          listType = null;
        };

        lines.forEach((line, lIdx) => {
          const trimmed = line.trim();
          if (!trimmed) {
            flushList(`${bIdx}-${lIdx}`);
            return;
          }
          if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
            if (listType === 'ol') flushList(`${bIdx}-${lIdx}`);
            listType = 'ul';
            listItems.push(trimmed.slice(2));
            return;
          }
          const olMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
          if (olMatch) {
            if (listType === 'ul') flushList(`${bIdx}-${lIdx}`);
            listType = 'ol';
            listItems.push(olMatch[1]);
            return;
          }
          flushList(`${bIdx}-${lIdx}`);

          if (trimmed.startsWith('> ')) {
            elements.push(
              <blockquote
                key={`${bIdx}-${lIdx}`}
                className="border-l-2 border-[#D97757]/60 pl-3 text-neutral-300 italic"
              >
                {renderInline(trimmed.slice(2))}
              </blockquote>
            );
          } else if (trimmed.startsWith('### ')) {
            elements.push(
              <h4 key={`${bIdx}-${lIdx}`} className="text-sm font-semibold text-neutral-100 pt-1">
                {renderInline(trimmed.slice(4))}
              </h4>
            );
          } else if (trimmed.startsWith('## ')) {
            elements.push(
              <h3 key={`${bIdx}-${lIdx}`} className="text-base font-semibold text-neutral-100 pt-1">
                {renderInline(trimmed.slice(3))}
              </h3>
            );
          } else {
            elements.push(<p key={`${bIdx}-${lIdx}`}>{renderInline(line)}</p>);
          }
        });

        flushList(`${bIdx}-end`);
        return <React.Fragment key={bIdx}>{elements}</React.Fragment>;
      })}
    </div>
  );
};
