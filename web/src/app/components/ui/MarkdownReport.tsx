import type { ReactNode } from 'react';

interface MarkdownReportProps {
  content: string;
}

/** Chuyển chuỗi inline **đậm**, *nghiêng* và `code` thành phần tử React an toàn (không dùng dangerouslySetInnerHTML) */
function renderInlineText(text: string): ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g);
  return tokens.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={idx} className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-indigo-300">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic text-slate-300">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

/** Bộ hiển thị báo cáo Markdown chuẩn sạch (hỗ trợ tiêu đề, bảng, danh sách, blockquote) */
export function MarkdownReport({ content }: MarkdownReportProps) {
  const lines = String(content || '').split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line || line === '---') {
      i += 1;
      continue;
    }

    // Nhận diện bảng Markdown
    if (line.startsWith('|') && i + 1 < lines.length && lines[i + 1].trim().startsWith('|')) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        tableLines.push(lines[i].trim());
        i += 1;
      }
      const parseRow = (row: string) =>
        row
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((cell) => cell.trim());

      const headers = parseRow(tableLines[0]);
      const dataRows = tableLines.slice(2).map(parseRow);
      blocks.push(
        <div key={`tbl-${i}`} className="my-3 overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/70">
          <table className="w-full border-collapse text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-900/90 text-slate-300">
                {headers.map((h, idx) => (
                  <th key={idx} className="px-3 py-2.5 font-semibold whitespace-nowrap">
                    {renderInlineText(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-slate-200">
              {dataRows.map((cells, rIdx) => (
                <tr key={rIdx} className="hover:bg-slate-900/50">
                  {cells.map((cell, cIdx) => (
                    <td key={cIdx} className="px-3 py-2.5 align-top">
                      {renderInlineText(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Tiêu đề cấp 1-4
    if (line.startsWith('#### ')) {
      blocks.push(
        <h4 key={`h4-${i}`} className="mt-3.5 mb-1.5 text-sm font-bold text-slate-100">
          {renderInlineText(line.slice(5))}
        </h4>
      );
      i += 1;
      continue;
    }
    if (line.startsWith('### ')) {
      blocks.push(
        <h3 key={`h3-${i}`} className="mt-4 mb-2 text-base font-bold text-indigo-300">
          {renderInlineText(line.slice(4))}
        </h3>
      );
      i += 1;
      continue;
    }
    if (line.startsWith('## ')) {
      blocks.push(
        <h2 key={`h2-${i}`} className="mt-5 mb-2 text-lg font-bold text-white">
          {renderInlineText(line.slice(3))}
        </h2>
      );
      i += 1;
      continue;
    }
    if (line.startsWith('# ')) {
      blocks.push(
        <h1 key={`h1-${i}`} className="mt-4 mb-2 text-xl font-extrabold text-white">
          {renderInlineText(line.slice(2))}
        </h1>
      );
      i += 1;
      continue;
    }

    // Blockquote cảnh báo / mẫu tin nhắn Lark
    if (line.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`q-${i}`}
          className="my-3 rounded-r-xl border-l-4 border-indigo-500 bg-indigo-950/35 px-4 py-3 text-sm leading-relaxed text-slate-200"
        >
          {quoteLines.map((ql, qIdx) => (
            <p key={qIdx} className={qIdx > 0 ? 'mt-1' : ''}>
              {renderInlineText(ql)}
            </p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Danh sách gạch đầu dòng hoặc đánh số
    if (/^([-*]|\d+\.)\s+/.test(line)) {
      const listItems: string[] = [];
      while (i < lines.length && /^([-*]|\d+\.)\s+/.test(lines[i].trim())) {
        listItems.push(lines[i].trim().replace(/^([-*]|\d+\.)\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="my-2 space-y-1.5 pl-4 text-sm leading-relaxed text-slate-200">
          {listItems.map((item, lIdx) => (
            <li key={lIdx} className="list-disc marker:text-indigo-400">
              {renderInlineText(item)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Đoạn văn bản thường
    blocks.push(
      <p key={`p-${i}`} className="my-2 text-sm leading-relaxed text-slate-200">
        {renderInlineText(line)}
      </p>
    );
    i += 1;
  }

  return <div className="space-y-1">{blocks}</div>;
}
