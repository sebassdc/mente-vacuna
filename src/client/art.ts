import { html, svg } from "lit-html";

export function cow(hat = true) {
  return html`<svg class="cow" viewBox="0 0 360 302" aria-hidden="true">
    <g stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="var(--coat)">
      <path d="M86 299 Q81 237 134 221 H228 Q283 238 277 299Z"/>
      <path fill="#ed623a" d="M106 235 Q177 211 251 230 L258 251 Q221 258 184 295 Q145 265 101 252Z"/>
      <path fill="none" stroke="#ffe7a2" stroke-width="3" stroke-dasharray="6 7" d="M115 247 Q159 261 184 282 Q210 257 241 245"/>
      <g class="head">
        <g class="ear">
          <path d="M101 124 Q60 84 14 110 Q3 119 17 141 Q43 184 95 147Z" fill="var(--patch)"/>
          <path d="M76 139 Q56 119 26 125 Q43 161 76 139Z" stroke="none" fill="var(--nose)"/>
          <path d="M38 110 L48 109" stroke="#fff5cb" stroke-width="4"/>
        </g>
        <g transform="translate(360 0) scale(-1 1)">
          <path d="M101 124 Q60 84 14 110 Q3 119 17 141 Q43 184 95 147Z" fill="var(--patch)"/>
          <path d="M76 139 Q56 119 26 125 Q43 161 76 139Z" stroke="none" fill="var(--nose)"/>
          <path d="M38 110 L48 109" stroke="#fff5cb" stroke-width="4"/>
        </g>
        <path d="M115 114 Q56 115 59 53 Q61 43 68 52 Q82 79 119 75Z M245 114 Q304 115 301 53 Q299 43 292 52 Q278 79 241 75Z" fill="#ffdd88"/>
        <path d="M99 99 Q180 47 261 99 Q277 117 278 159 Q314 242 195 254 Q61 262 81 163 Q80 117 99 99Z"/>
        <path d="M88 143 Q90 100 124 98 Q169 103 162 143 Q157 185 115 185 Q81 183 88 143Z" fill="var(--patch)" stroke="none"/>
        <path d="M194 94 Q190 123 223 115 Q242 104 255 134 L274 139 Q270 96 229 91Z" fill="var(--patch)" stroke="none"/>
        <g class="eyes">
          ${[126,226].map(x=>svg`<g transform="translate(${x} 149)">
            <ellipse rx="16" ry="21" fill="currentColor" stroke="#fffdf0" stroke-width="5"/>
            <circle cx="4" cy="-8" r="5" stroke="none" fill="white"/>
          </g>`)}
        </g>
        <path d="M109 120q11-10 23-5" stroke="#fff5cb" stroke-width="4" fill="none"/>
        <path d="M220 114q12-5 23 5" stroke-width="5" fill="none"/>
        <path d="M97 177l-6 7m16-5-5 7m151-9-6 7m16-5-5 7" stroke="#f48d62" stroke-width="4"/>
        <path d="M92 210 Q92 175 139 177 Q181 184 219 177 Q272 175 268 219 Q265 264 178 263 Q89 265 92 210Z" fill="var(--nose)"/>
        <path d="M103 221 Q125 264 234 242 Q253 238 261 225 Q247 258 177 258 Q118 258 103 221Z" fill="#db734f" opacity=".45" stroke="none"/>
        <path d="M110 200q4-9 21-10" stroke="#ffdfb1" stroke-width="6" fill="none"/>
        <g fill="currentColor" stroke="none"><ellipse cx="139" cy="210" rx="9" ry="12" transform="rotate(-24 139 210)"/>
          <ellipse cx="220" cy="210" rx="9" ry="12" transform="rotate(24 220 210)"/></g>
        <path d="M157 228 Q177 245 204 224m-3-3 7 6" fill="none" stroke-width="5"/>
        ${hat ? svg`<g transform="rotate(-6 180 88)">
          <path fill="#de7430" d="M97 85 Q111 0 144 11 Q180 28 205 12 Q244 -9 262 87Z"/>
          <path d="M126 48 Q133 21 149 28 Q182 43 216 23" stroke="#ffbc51" stroke-width="9" fill="none"/>
          <path fill="#dd4c32" d="M105 61 Q181 78 251 54 L259 77 L100 81Z"/>
          <path fill="#ffb52c" d="M51 56 Q112 85 179 80 Q252 80 304 51 Q317 45 310 66 Q295 116 188 109 Q76 116 46 71 Q36 52 51 56Z"/>
          <path d="M65 74 Q86 91 122 92 M270 83l13-6" stroke="#fff1a3" stroke-width="5"/>
          <path fill="#ffdb55" stroke-width="4" d="M179 45l9 14 16 2-11 13 3 17-17-8-15 8 2-17-12-12 17-3Z"/>
        </g>` : svg`<path d="M149 85Q118 61 137 54L174 66Q153 26 179 43Q204 57 212 88" fill="var(--coat)"/>`}
      </g>
    </g>
  </svg>`;
}

const paths = {
  right: "M4 12h16m-6-6 6 6-6 6",
  people: "M16 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M9 3a4 4 0 1 0 .01 0M16 4a4 4 0 0 1 0 7m2 4q4 1 4 6",
  sound: "M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8m3-11q7 7 0 14",
  mute: "M3 9h4l5-5v16l-5-5H3zM17 9l6 6m-6 0 6-6",
  copy: "M9 9h12v12H9zM15 5V3H3v12h2",
  notes: "M14 4H4v16h16v-9M9 15l1-4 9-9 3 3-9 9z",
  tick: "M3 12l6 6L21 6",
  leave: "M10 3H3v18h7m-1-9h13m-5-5 5 5-5 5",
  time: "M12 5a8 8 0 1 0 .01 0M10 2h4m-2 7v4l3 1",
  book: "M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4Q16 3 12 6v15",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 5v2",
  close: "M6 6l12 12M6 18 18 6",
  skip: "M5 5v14l10-7zM19 5v14",
  star: "M12 2l3 6 7 2-5 5 1 7-6-3-6 3 1-7-5-5 7-2z",
};

export function icon(name: keyof typeof paths) {
  return html`<svg aria-hidden="true" class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d=${paths[name]} /></svg>`;
}

export function wordmark() {
  return html`<h1 class="wordmark" aria-label="Mente Vacuna"><span>Mente</span> <span>Vacuna</span></h1>`;
}

// El disfraz está hecho con retazos de fieltro, dos conos de cartón y demasiada cinta.
export function pinkCow() {
  return html`<svg class="cow rosy" viewBox="0 0 360 320" aria-hidden="true">
    <g stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">
      <g fill="none">
        <path d="M257 288Q313 305 329 264Q335 236 315 240C294 248 321 278 347 248" stroke-width="17"/>
        <path d="M257 288Q313 305 329 264Q335 236 315 240C294 248 321 278 347 248" stroke="#ff81a6" stroke-width="8"/>
      </g>
      <path d="M70 301Q74 238 122 218L239 218Q287 236 291 294Q257 315 167 311Q106 311 70 301Z" fill="#fff8dc"/>
      <path d="M87 255Q150 286 96 307L73 300Z M249 247Q283 262 287 293L238 303Q211 278 249 247Z" fill="currentColor" stroke="none"/>
      <path d="M105 257Q166 290 246 257L243 277Q170 312 102 276Z" fill="#ed5137"/>
      <g transform="rotate(9 172 295)" stroke-width="4">
        <circle cx="172" cy="309" r="7" fill="#ed812c"/>
        <path d="M149 307L155 284Q157 273 172 273T189 284L195 307Z" fill="#ffcc41"/>
        <path d="M155 300H190M164 285L166 281" fill="none"/>
      </g>

      <g class="pig-head">
        <!-- Orejas de tela del disfraz y los dos cuernos desiguales. -->
        <path d="M104 96Q72 42 13 69Q29 117 89 115Z M248 78Q285 28 344 54Q323 108 271 99Z" fill="currentColor"/>
        <path d="M79 99Q62 78 30 78Q49 105 79 99Z M278 83Q299 61 324 64Q306 84 278 83Z" stroke="none" fill="#dcbfb2"/>
        <path d="M87 79L101 10L136 66Z" fill="#ffc961"/>
        <path d="M96 33L112 37M92 53L123 59" stroke="#a96839" stroke-width="4"/>
        <g class="loose-horn">
          <path d="M232 39L274 34L303 21L296 47L256 72Z" fill="#ffcb63"/>
          <path d="M274 35L282 49L267 47" stroke-width="4" fill="none"/>
        </g>
        <!-- Capucha torcida, con parches y una costura abierta. -->
        <path d="M62 155Q38 72 130 40Q231 7 282 87Q318 138 292 209Q277 256 220 267L198 258L181 270Q118 289 66 241Q37 209 62 155Z" fill="#fffcef"/>
        <path d="M80 72Q125 25 166 39L154 64Q156 89 134 88Q104 78 82 112L68 95Z
          M210 42Q250 47 272 79Q249 109 214 89Q197 76 210 42Z
          M57 193Q86 163 107 192L111 245Q69 260 57 193Z
          M282 145Q310 145 289 205Q282 234 249 248L243 214Z"
          stroke="none" fill="currentColor"/>
        <path d="M66 115Q92 47 159 48L205 39L229 50M63 173Q29 242 136 264M204 257Q291 239 289 169"
          fill="none" stroke-width="3.5" stroke-dasharray="7 9"/>
        <path d="M179 35L183 54L176 72L188 86M168 47L193 42M169 63L193 67M171 81L195 76" stroke-width="4" fill="none"/>
        <path d="M215 26L247 15L263 59L230 68Z" fill="#f6da94" stroke-width="4"/>
        <path d="M230 32L237 29M235 44L242 41M238 54L246 52" stroke="#be9354" stroke-width="3"/>
        <g stroke-width="4">
          <circle cx="130" cy="71" r="15" fill="#ffdf6d"/>
          <path d="M123 66L137 77M136 64L125 78" fill="none"/>
          <circle cx="223" cy="62" r="11" fill="#fffbea"/>
          <circle cx="219" cy="66" r="4" stroke="none" fill="currentColor"/>
        </g>
        <!-- Las orejas reales sobresalen por los agujeros. -->
        <path d="M112 141Q81 92 27 107Q24 149 46 173L87 182Z M232 128Q283 77 319 97Q324 145 282 173L253 157Z" fill="#ff93b0"/>
        <path d="M42 121Q52 148 85 157Q70 124 42 121Z M302 111Q276 118 261 146Q295 139 302 111Z" fill="#da467b" stroke="none"/>
        <path d="M78 169Q91 85 183 93Q264 91 277 167Q296 233 220 253Q155 272 102 240Q62 219 78 169Z" fill="#ff94b5"/>
        <path d="M77 180Q95 237 164 242Q246 247 277 189Q275 255 174 257Q67 248 77 180Z"
          fill="#f16394" stroke="none"/>
        <path d="M89 155Q110 91 178 105Q239 94 263 145" stroke="#ffc8d3" stroke-width="6" fill="none"/>
        <path d="M118 122l17 3M207 120q11-11 21-5" stroke-width="5" fill="none"/>
        <g fill="#fffdf1" stroke-width="4.5">
          <ellipse cx="136" cy="146" rx="16" ry="19"/>
          <ellipse cx="215" cy="142" rx="16" ry="19"/>
        </g>
        <g class="shifty" fill="currentColor" stroke="none">
          <circle cx="142" cy="144" r="8"/><circle cx="221" cy="140" r="8"/>
        </g>
        <g fill="#ee5287" stroke="none">
          <ellipse cx="105" cy="177" rx="17" ry="10"/>
          <ellipse cx="248" cy="172" rx="17" ry="10"/>
        </g>
        <g class="snout" transform="rotate(-4 178 190)">
          <ellipse cx="178" cy="193" rx="57" ry="36" fill="#d84878"/>
          <ellipse cx="178" cy="186" rx="56" ry="34" fill="#ff709e" stroke-width="5"/>
          <path d="M140 174q9-12 34-13" fill="none" stroke="#ffd1dc" stroke-width="6"/>
          <g stroke="none" fill="#632342">
            <ellipse cx="157" cy="187" rx="10" ry="17"/>
            <ellipse cx="200" cy="187" rx="10" ry="17"/>
          </g>
        </g>
        <path d="M193 237q11 3 18-5" stroke-width="5" fill="none"/>
        <path class="sweat" d="M259 127Q244 146 254 153Q273 162 259 127Z" fill="#9cf2f7" stroke-width="3"/>
        <path d="M60 195l26 7-5 26-26-8Z" fill="#ffca48" stroke-width="4"/>
        <path d="M63 204l14 14m0-11-13 7" stroke-width="3"/>
      </g>
    </g>
  </svg>`;
}
