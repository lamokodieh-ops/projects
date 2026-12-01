// Renders the light markdown the model sends: **bold** becomes bold, everything else stays plain text.
// Line breaks are kept by the .stream box (white-space: pre-wrap).
export function StreamText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*\n]+\*\*)/g);
  return (
    <>
      {parts.map((part, i) =>
        /^\*\*[^*\n]+\*\*$/.test(part) ? <strong key={i}>{part.slice(2, -2)}</strong> : <span key={i}>{part}</span>,
      )}
    </>
  );
}
