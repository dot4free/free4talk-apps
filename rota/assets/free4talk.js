const ALLOWED_ORIGINS = [
  'https://www.free4talk.com',
  'https://free4talk.com',
  'http://localhost:6969',
];

const COMMAND = {
  ME: 'ME',
  PARTICIPANT_LIST: 'PARTICIPANT_LIST',
  DISPLAY_MODE: 'DISPLAY_MODE',
  READY: 'READY',
  MESSAGE: 'MESSAGE',
};

const PROTOCOL = {
  TCP: 'TCP',
  UDP: 'UDP',
};

function normalizeOrigin(raw) {
  if (typeof raw !== 'string' || !raw || raw === 'null') return '';
  try {
    const url = new URL(raw);
    return url.origin !== 'null' ? url.origin : '';
  } catch (_) {
    return '';
  }
}

export function createFree4TalkClient() {
  const isEmbedded = Boolean(window.parent && window.parent !== window);

  const detectParentOrigin = () => {
    const candidates = [];
    if (
      window.location &&
      window.location.ancestorOrigins &&
      window.location.ancestorOrigins.length > 0
    ) {
      candidates.push(window.location.ancestorOrigins[0]);
    }
    if (document.referrer) {
      candidates.push(document.referrer);
    }

    for (let i = 0; i < candidates.length; i += 1) {
      const norm = normalizeOrigin(candidates[i]);
      if (norm && ALLOWED_ORIGINS.includes(norm)) {
        return norm;
      }
    }
    return ALLOWED_ORIGINS[0];
  };

  let activeParentOrigin = detectParentOrigin();

  const postMessage = (data = {}) => {
    if (!isEmbedded) return;
    window.parent.postMessage(data, activeParentOrigin);
  };

  const sendReady = () => {
    postMessage({ cmd: COMMAND.READY });
  };

  const sendMessage = (to, data, { protocol = PROTOCOL.TCP } = {}) => {
    const targets = Array.isArray(to)
      ? to.map((x) => (x != null ? String(x) : '')).filter(Boolean).join('|')
      : to != null
      ? String(to)
      : '';
    if (!targets) return;
    postMessage({
      cmd: COMMAND.MESSAGE,
      protocol,
      to: targets,
      data,
    });
  };

  const sendTcpMessage = (to, data) =>
    sendMessage(to, data, { protocol: PROTOCOL.TCP });

  const sendUdpMessage = (to, data) =>
    sendMessage(to, data, { protocol: PROTOCOL.UDP });

  const handleMessage = (event) => {
    if (!isEmbedded) return;
    if (event.source !== window.parent) return;

    const msgOrigin = normalizeOrigin(event.origin);
    if (!msgOrigin || !ALLOWED_ORIGINS.includes(msgOrigin)) return;
    activeParentOrigin = msgOrigin;

    const message = event.data;
    if (!message || typeof message !== 'object') return;

    const from = message.from != null ? String(message.from) : '';
    const { data } = message;

    switch (message.cmd) {
      case COMMAND.ME:
        window.dispatchEvent(
          new window.CustomEvent('free4talk:me', { detail: { from, data } })
        );
        break;
      case COMMAND.PARTICIPANT_LIST:
        window.dispatchEvent(
          new window.CustomEvent('free4talk:participant-list', {
            detail: { from, data },
          })
        );
        break;
      case COMMAND.DISPLAY_MODE:
        window.dispatchEvent(
          new window.CustomEvent('free4talk:display-mode', {
            detail: { from, data },
          })
        );
        break;
      case COMMAND.READY:
        window.dispatchEvent(
          new window.CustomEvent('free4talk:ready', { detail: { from, data } })
        );
        break;
      case COMMAND.MESSAGE:
        window.dispatchEvent(
          new window.CustomEvent('free4talk:message', { detail: { from, data } })
        );
        break;
      default:
        break;
    }
  };

  const createClientIframe = (
    type,
    id,
    {
      fontFamily = '',
      fontSize = '',
      fontWeight = '',
      fontStyle = '',
      lineHeight = '',
      letterSpacing = '',
      color = '',
      textAlign = '',
      textDecoration = '',
      textDecorationColor = '',
      textDecorationStyle = '',
      textDecorationThickness = '',
      textUnderlineOffset = '',
      textTransform = '',
      textShadow = '',
      whiteSpace = '',
      wordBreak = '',
      overflowWrap = '',
      textOverflow = '',
      width = '',
      height = '',
      minWidth = '',
      minHeight = '',
      maxWidth = '',
      maxHeight = '',
      overflow = '',
    } = {}
  ) => {
    const params = new window.URLSearchParams({
      type,
      id: String(id),
      fontFamily,
      fontSize,
      fontWeight,
      fontStyle,
      lineHeight,
      letterSpacing,
      color,
      textAlign,
      textDecoration,
      textDecorationColor,
      textDecorationStyle,
      textDecorationThickness,
      textUnderlineOffset,
      textTransform,
      textShadow,
      whiteSpace,
      wordBreak,
      overflowWrap,
      textOverflow,
      width,
      height,
      minWidth,
      minHeight,
      maxWidth,
      maxHeight,
      overflow,
    });

    const iframe = document.createElement('iframe');
    iframe.src = `${activeParentOrigin}/external-app-client.html?${params.toString()}`;
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    iframe.setAttribute('scrolling', 'no');
    if (width) iframe.style.width = width;
    if (height) iframe.style.height = height;
    iframe.title =
      type === 'avatar' ? 'Participant avatar' : 'Participant name';
    iframe.className = `f4t-client-frame f4t-client-${type}`;
    iframe.tabIndex = -1;
    return iframe;
  };

  window.addEventListener('message', handleMessage);

  return {
    isEmbedded,
    getParentOrigin: () => activeParentOrigin,
    sendReady,
    sendMessage,
    sendTcpMessage,
    sendUdpMessage,
    createClientIframe,
  };
}
