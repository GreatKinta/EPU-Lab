const lamps = ["led", "green", "yellow", "red", "rgb"];
export default function PartIcon({
  kind: k,
  value: v,
}: {
  kind: string;
  value: number;
}) {
  const on = Boolean(v);
  const tone = on
    ? k === "red"
      ? "#f65748"
      : k === "yellow"
        ? "#ffca27"
        : "#7cef85"
    : "#9ab6a8";
  return (
    <svg viewBox="0 0 100 46" width="100%" height="36" aria-hidden="true">
      {lamps.includes(k) ? (
        <>
          <path d="M44 25v20m12-20v17" stroke="#8c9c9e" strokeWidth="3" />
          <circle cx="50" cy="19" r="19" fill={tone} opacity={on ? 0.3 : 0} />
          <path
            d="M38 31h24v-4h-2V15a10 10 0 0 0-20 0v12h-2z"
            stroke="#39795a"
            fill={tone}
          />
          <path d="M44 16q0-5 5-6" fill="none" stroke="white" strokeWidth="3" />
        </>
      ) : ["distance", "rear"].includes(k) ? (
        <>
          <rect x="6" y="5" width="88" height="34" rx="4" fill="#2a6887" />
          {[26, 74].map((cx) => (
            <g key={cx}>
              <circle
                cx={cx}
                cy="22"
                r="15"
                stroke="#b4c6c7"
                strokeWidth="4"
                fill="#152829"
              />
              <circle
                cx={cx}
                cy="22"
                r="9"
                stroke="#5b7778"
                strokeDasharray="2 2"
              />
            </g>
          ))}
          <rect x="45" y="14" width="10" height="16" fill="#172321" />
        </>
      ) : ["buzzer", "tone"].includes(k) ? (
        <>
          <circle
            cx="50"
            cy="22"
            r="19"
            fill="#1b302e"
            stroke="#7a9391"
            strokeWidth="3"
          />
          <circle cx="50" cy="22" r="5" fill="#020a08" />
          {on && (
            <path
              d="M75 9q10 13 0 26m6-30q13 17 0 34M25 9q-10 13 0 26"
              fill="none"
              stroke="#e9a329"
              strokeWidth="3"
            />
          )}
        </>
      ) : ["fan", "pump", "motor", "stepper", "servo"].includes(k) ? (
        <g transform={"rotate(" + v + " 50 23)"}>
          {on && k !== "servo" && (
            <animateTransform
              attributeName="transform"
              type="rotate"
              from="0 50 23"
              to="360 50 23"
              dur="1s"
              repeatCount="indefinite"
            />
          )}
          {(k === "servo" ? [0] : [0, 90, 180, 270]).map((a) => (
            <ellipse
              key={a}
              cx="50"
              cy="12"
              rx="6"
              ry="11"
              transform={"rotate(" + a + " 50 23)"}
              fill="#5095ab"
            />
          ))}
          <circle cx="50" cy="23" r="6" fill="#253e45" />
        </g>
      ) : (
        <>
          <rect x="10" y="3" width="80" height="38" rx="5" fill="#246758" />
          <rect x="20" y="8" width="60" height="26" rx="3" fill="#122e2b" />
          <text x="50" y="26" fontSize="14" textAnchor="middle" fill="#adf0bc">
            {Number(v || 0).toFixed(1)}
          </text>
          {[16, 84].map((x) => (
            <circle key={x} cx={x} cy="22" r="3" fill="#e8b87d" />
          ))}
        </>
      )}
    </svg>
  );
}
