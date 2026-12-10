// Mango's pictures, drawn here: the small head for the chat window, the full-body monkey on the round
// button, and the Slack mark on "Send in Slack".

// Helper's avatar: a small monkey. It bobs, blinks and wiggles its ears; while thinking it tilts its head and looks around.
// Drawn here, not borrowed from any product. Motion is off for people who ask for reduced motion.
export function HelperAvatar({ size = 32, thinking = false }: { size?: number; thinking?: boolean }) {
  return <svg className={`helper-avatar ${thinking ? "is-thinking" : ""}`} width={size} height={size} viewBox="0 0 48 48" aria-hidden="true">
    <g className="ha-body">
      <g className="ha-ear is-left"><circle cx="8.5" cy="24" r="6.2" fill="#9a6440" /><circle cx="8.5" cy="24" r="3.6" fill="#f4c9a2" /></g>
      <g className="ha-ear is-right"><circle cx="39.5" cy="24" r="6.2" fill="#9a6440" /><circle cx="39.5" cy="24" r="3.6" fill="#f4c9a2" /></g>
      <circle cx="24" cy="23" r="15.5" fill="#9a6440" />
      <path d="M21 8.2q3-3.4 5.6-.4q-2.4-.6-3 1.6z" fill="#7d4e31" />
      <ellipse cx="20" cy="19" rx="6.6" ry="7" fill="#f6d8b6" />
      <ellipse cx="28" cy="19" rx="6.6" ry="7" fill="#f6d8b6" />
      <ellipse cx="24" cy="29" rx="10.5" ry="8" fill="#f6d8b6" />
      <g className="ha-eyes">
        <ellipse cx="20" cy="20.5" rx="2.3" ry="2.9" fill="#3b2a20" />
        <ellipse cx="28" cy="20.5" rx="2.3" ry="2.9" fill="#3b2a20" />
        <circle cx="20.8" cy="19.4" r=".9" fill="#fff" />
        <circle cx="28.8" cy="19.4" r=".9" fill="#fff" />
      </g>
      <circle cx="14.6" cy="27" r="2.2" fill="#ec8f7a" opacity=".5" />
      <circle cx="33.4" cy="27" r="2.2" fill="#ec8f7a" opacity=".5" />
      <circle cx="22.6" cy="26.4" r=".8" fill="#7d4e31" />
      <circle cx="25.4" cy="26.4" r=".8" fill="#7d4e31" />
      <path className="ha-mouth" d="M20.5 30q3.5 3.2 7 0" fill="none" stroke="#7d4e31" strokeWidth="1.6" strokeLinecap="round" />
    </g>
  </svg>;
}

// Helper standing in the lower-right corner: the same monkey, full body. It breathes and blinks, swings its
// tail, waves when you point at it, and scratches its head while it thinks.
export function HelperBuddy({ thinking = false }: { thinking?: boolean }) {
  const fur = "#9a6440", dark = "#7d4e31", skin = "#f6d8b6", inner = "#f4c9a2";
  return <svg className={`helper-buddy ${thinking ? "is-thinking" : ""}`} width="66" height="84" viewBox="0 0 66 84" aria-hidden="true">
    <ellipse className="hb-shadow" cx="33" cy="80" rx="15" ry="2.6" fill="rgba(74,50,38,.22)" />
    <g className="hb-all">
      <path className="hb-tail" d="M42 64c9 2 14-4 13-11c-1-6-7-7-9-3" fill="none" stroke={fur} strokeWidth="3.4" strokeLinecap="round" />
      <ellipse cx="26.5" cy="74" rx="4.6" ry="4" fill={fur} /><ellipse cx="26" cy="77" rx="4.4" ry="2.2" fill={inner} />
      <ellipse cx="39.5" cy="74" rx="4.6" ry="4" fill={fur} /><ellipse cx="40" cy="77" rx="4.4" ry="2.2" fill={inner} />
      <ellipse cx="33" cy="60" rx="12.5" ry="13.5" fill={fur} />
      <ellipse cx="33" cy="62" rx="8" ry="9.5" fill={skin} />
      <g className="hb-arm is-left"><path d="M22.5 53c-4 4-5.5 8-5 12" fill="none" stroke={fur} strokeWidth="4.6" strokeLinecap="round" /><circle cx="17.6" cy="66" r="2.8" fill={inner} /></g>
      <g className="hb-arm is-right"><path d="M43.5 53c4 4 5.5 8 5 12" fill="none" stroke={fur} strokeWidth="4.6" strokeLinecap="round" /><circle cx="48.4" cy="66" r="2.8" fill={inner} /></g>
      <g className="hb-head">
        <g className="ha-ear"><circle cx="16.5" cy="27" r="6" fill={fur} /><circle cx="16.5" cy="27" r="3.5" fill={inner} /></g>
        <g className="ha-ear is-right"><circle cx="49.5" cy="27" r="6" fill={fur} /><circle cx="49.5" cy="27" r="3.5" fill={inner} /></g>
        <circle cx="33" cy="26" r="15" fill={fur} />
        <path d="M30 11.4q3-3.4 5.6-.4q-2.4-.6-3 1.6z" fill={dark} />
        <ellipse cx="29" cy="22" rx="6.4" ry="6.8" fill={skin} /><ellipse cx="37" cy="22" rx="6.4" ry="6.8" fill={skin} />
        <ellipse cx="33" cy="31.5" rx="10.2" ry="7.6" fill={skin} />
        <g className="ha-eyes">
          <ellipse cx="29" cy="23.4" rx="2.2" ry="2.8" fill="#3b2a20" /><ellipse cx="37" cy="23.4" rx="2.2" ry="2.8" fill="#3b2a20" />
          <circle cx="29.8" cy="22.3" r=".85" fill="#fff" /><circle cx="37.8" cy="22.3" r=".85" fill="#fff" />
        </g>
        <circle cx="23.8" cy="29.6" r="2.1" fill="#ec8f7a" opacity=".5" /><circle cx="42.2" cy="29.6" r="2.1" fill="#ec8f7a" opacity=".5" />
        <circle cx="31.7" cy="29" r=".75" fill={dark} /><circle cx="34.3" cy="29" r=".75" fill={dark} />
        <path className="hb-mouth" d="M29.6 32.4q3.4 3 6.8 0" fill="none" stroke={dark} strokeWidth="1.5" strokeLinecap="round" />
      </g>
    </g>
  </svg>;
}

export function SlackMark() {
  return <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true">
    <rect x="9" y="2" width="4" height="9" rx="2" fill="#36c5f0" /><rect x="13" y="13" width="4" height="9" rx="2" fill="#2eb67d" />
    <rect x="2" y="11" width="9" height="4" rx="2" fill="#e01e5a" /><rect x="13" y="9" width="9" height="4" rx="2" fill="#ecb22e" />
  </svg>;
}
