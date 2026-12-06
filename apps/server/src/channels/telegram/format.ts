function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatTextSegment(segment: string): string {
  let out = escapeHtml(segment);
  // *negrito*
  out = out.replace(/\*([^*\n]+)\*/g, '<b>$1</b>');
  // ~tachado~
  out = out.replace(/~([^~\n]+)~/g, '<s>$1</s>');
  // _itálico_ (apenas quando delimitado por início/espaço e fim/pontuação)
  out = out.replace(/(\s|^)_([^_\n]+)_(?=[\s).,!?]|$)/g, '$1<i>$2</i>');
  return out;
}

const URL_SEGMENT_REGEX = /(https?:\/\/[^\s<>"{}|\\^`[\]]+)/gi;

export function whatsappToTelegramHtml(text: string): string {
  const parts = text.split(URL_SEGMENT_REGEX);
  return parts
    .map((part, idx) => {
      // Índices ímpares no split com grupo capturante são as URLs
      if (idx % 2 === 1) {
        return escapeHtml(part);
      }
      return formatTextSegment(part);
    })
    .join('');
}
