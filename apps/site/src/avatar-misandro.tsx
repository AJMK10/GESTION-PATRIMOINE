import { useEffect, useState } from 'react';
import './avatar-misandro.css';

/**
 * Misandro en personnage dessiné (style dessin animé), d'après sa photo : il cligne des yeux,
 * bouge la tête, ouvre la bouche quand il parle et fait des gestes avec le bras.
 * Dessin entièrement en SVG : aucun fichier ni service extérieur.
 */
export type Geste = 'repos' | 'coucou' | 'montre' | 'explique' | 'pouce';

type Bouche = 0 | 1 | 2 | 3 | 'sourire';

/** Suite d'ouvertures de bouche qui donne l'illusion de la parole. */
const SYLLABES: Bouche[] = [1, 2, 1, 3, 2, 1, 0, 2, 3, 1, 2, 0];

const PEAU = '#6e4229';
const PEAU_OMBRE = '#5c3622';
const CHEVEUX = '#15110f';
const TEE_SHIRT = '#1f2128';

/** Petites boucles sur le dessus de la tête (cheveux crépus). */
const BOUCLES = Array.from({ length: 15 }, (_, i) => {
  const a = Math.PI * (1.08 + (i * 0.84) / 14);
  return { x: 150 + 50 * Math.cos(a), y: 64 + 36 * Math.sin(a), r: 7 + (i % 3) };
});

function BoucheDessin({ forme }: { forme: Bouche }) {
  if (forme === 'sourire') {
    return (
      <g>
        <path d="M134 141 Q150 157 166 141 Q150 149 134 141 Z" fill="#3b1212" />
        <path d="M138 142.6 Q150 147.5 162 142.6 L161 144.4 Q150 149 139 144.4 Z" fill="#fff" />
        <path d="M133 140.5 Q150 158.5 167 140.5" fill="none" stroke="#b9797a" strokeWidth="2.4" />
      </g>
    );
  }
  if (forme === 0) {
    return (
      <g>
        <path
          d="M134 143 Q142 139 150 141 Q158 139 166 143 Q158 145.5 150 145 Q142 145.5 134 143 Z"
          fill="#8f514c"
        />
        <path d="M135 143.6 Q150 153 165 143.6 Q150 147.6 135 143.6 Z" fill="#b9797a" />
      </g>
    );
  }
  const { rx, ry } =
    forme === 1 ? { rx: 9, ry: 3.6 } : forme === 2 ? { rx: 10.5, ry: 6.5 } : { rx: 6.5, ry: 6.5 };
  const cy = 146;
  return (
    <g>
      <ellipse cx="150" cy={cy} rx={rx} ry={ry} fill="#3b1212" />
      <ellipse cx="150" cy={cy + ry * 0.55} rx={rx * 0.6} ry={ry * 0.4} fill="#c9605e" />
      {forme !== 3 && (
        <rect x={150 - rx * 0.7} y={cy - ry} width={rx * 1.4} height={ry * 0.5} rx="1" fill="#fff" />
      )}
      <path
        d={`M${150 - rx - 3} ${cy - 0.5} Q150 ${cy - ry - 4} ${150 + rx + 3} ${cy - 0.5}`}
        fill="none"
        stroke="#8f514c"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d={`M${150 - rx - 1} ${cy + 0.5} Q150 ${cy + ry + 5} ${150 + rx + 1} ${cy + 0.5}`}
        fill="none"
        stroke="#b9797a"
        strokeWidth="3.4"
        strokeLinecap="round"
      />
    </g>
  );
}

export function AvatarMisandro({ parle, geste }: { parle: boolean; geste: Geste }) {
  const [bouche, setBouche] = useState<Bouche>(0);
  const [cligne, setCligne] = useState(false);

  // La bouche bouge pendant qu'il parle ; au repos, elle sourit quand il salue.
  useEffect(() => {
    if (!parle) {
      setBouche(geste === 'coucou' || geste === 'pouce' ? 'sourire' : 0);
      return;
    }
    let i = Math.floor(Math.random() * SYLLABES.length);
    const t = setInterval(() => {
      i = (i + 1 + (Math.random() < 0.3 ? 1 : 0)) % SYLLABES.length;
      setBouche(SYLLABES[i]!);
    }, 105);
    return () => clearInterval(t);
  }, [parle, geste]);

  // Clignement des yeux, à un rythme irrégulier comme une vraie personne.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const suivant = () => {
      t = setTimeout(
        () => {
          setCligne(true);
          t = setTimeout(() => {
            setCligne(false);
            suivant();
          }, 140);
        },
        2200 + Math.random() * 3200,
      );
    };
    suivant();
    return () => clearTimeout(t);
  }, []);

  const main = geste === 'montre' ? 'index' : geste === 'pouce' ? 'pouce' : 'ouverte';

  return (
    <svg
      className={`avatar-mis geste-${geste}${parle ? ' parle' : ''}${cligne ? ' cligne' : ''}`}
      viewBox="0 0 300 250"
      role="img"
      aria-label="Misandro, guide SIGP, en dessin"
    >
      {/* Bras gauche (côté droit de l'image), toujours au repos */}
      <g className="bras-d">
        <rect x="190" y="192" width="32" height="58" rx="14" fill={TEE_SHIRT} />
      </g>

      {/* Buste */}
      <path
        d="M58 250 C60 214 82 192 116 184 C128 181 138 186 150 186 C162 186 172 181 184 184 C218 192 240 214 242 250 Z"
        fill={TEE_SHIRT}
      />
      <path d="M132 150 L132 184 C138 192 162 192 168 184 L168 150 Z" fill={PEAU_OMBRE} />
      <path d="M128 183 C134 195 166 195 172 183" fill="none" stroke="#0f1014" strokeWidth="4" />
      <ellipse cx="150" cy="174" rx="18" ry="6" fill="#3e2416" opacity="0.55" />

      {/* Tête */}
      <g className="tete">
        <ellipse cx="107" cy="92" rx="8" ry="13" fill={CHEVEUX} />
        <ellipse cx="193" cy="92" rx="8" ry="13" fill={CHEVEUX} />
        <ellipse cx="102" cy="108" rx="7.5" ry="12.5" fill={PEAU_OMBRE} />
        <ellipse cx="198" cy="108" rx="7.5" ry="12.5" fill={PEAU_OMBRE} />
        <path
          d="M104 100 C104 66 124 50 150 50 C176 50 196 66 196 100 C196 130 188 152 172 164 C164 170 157 173 150 173 C143 173 136 170 128 164 C112 152 104 130 104 100 Z"
          fill={PEAU}
        />
        <ellipse cx="150" cy="76" rx="24" ry="8" fill="#fff" opacity="0.07" />
        <path
          d="M108 118 C112 140 122 156 136 166 C120 160 108 142 108 118 Z"
          fill={PEAU_OMBRE}
          opacity="0.5"
        />
        <path
          d="M192 118 C188 140 178 156 164 166 C180 160 192 142 192 118 Z"
          fill={PEAU_OMBRE}
          opacity="0.5"
        />

        {/* Cheveux */}
        <path
          d="M100 98 C94 58 118 28 150 28 C182 28 206 58 200 98 C198 86 194 78 188 74 C176 68 124 68 112 74 C106 78 102 86 100 98 Z"
          fill={CHEVEUX}
        />
        {BOUCLES.map((b, i) => (
          <circle key={i} cx={b.x} cy={b.y} r={b.r} fill={CHEVEUX} />
        ))}

        {/* Sourcils */}
        <g className="sourcils">
          <path
            d="M119 89 Q130 82 141 88"
            fill="none"
            stroke="#120d0b"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path
            d="M159 88 Q170 82 181 89"
            fill="none"
            stroke="#120d0b"
            strokeWidth="5"
            strokeLinecap="round"
          />
        </g>

        {/* Yeux */}
        {[130, 170].map((x) => (
          <g key={x} className="oeil">
            <ellipse cx={x} cy="100" rx="9" ry="5.6" fill="#f7f3ef" />
            <circle className="iris" cx={x} cy="100.5" r="4.3" fill="#2a1911" />
            <circle cx={x} cy="100.5" r="2" fill="#0b0705" />
            <circle cx={x + 1.5} cy="98.8" r="1.1" fill="#fff" />
            <path
              d={`M${x - 9.5} 99.2 Q${x} 93.2 ${x + 9.5} 99.2`}
              fill="none"
              stroke="#24150e"
              strokeWidth="1.9"
              strokeLinecap="round"
            />
            <ellipse className="paupiere" cx={x} cy="100" rx="10" ry="6.4" fill={PEAU} />
          </g>
        ))}

        {/* Nez */}
        <path
          d="M144 104 C143 116 138 122 139 127 C141 131 146 131 150 130 C154 131 159 131 161 127 C162 122 157 116 156 104"
          fill={PEAU_OMBRE}
        />
        <ellipse cx="144.5" cy="127.6" rx="2.6" ry="1.6" fill="#3a2013" />
        <ellipse cx="155.5" cy="127.6" rx="2.6" ry="1.6" fill="#3a2013" />

        {/* Moustache légère et barbe au menton */}
        <path
          d="M136 137.5 Q150 132.5 164 137.5"
          fill="none"
          stroke="#24170f"
          strokeWidth="2.6"
          opacity="0.55"
        />
        <path
          d="M134 154 C138 166 144 175 150 176 C156 175 162 166 166 154 C160 160 140 160 134 154 Z"
          fill="#1b1310"
        />

        <BoucheDessin forme={bouche} />
      </g>

      {/* Bras droit (côté gauche de l'image) : c'est lui qui fait les gestes */}
      <g className="bras-g">
        <rect x="78" y="192" width="32" height="58" rx="14" fill={TEE_SHIRT} />
        <g className="avant-bras-g">
          <rect x="82.5" y="236" width="23" height="54" rx="11.5" fill={PEAU} />
          <g className={`main main-${main}`}>
            {main === 'ouverte' && (
              <>
                <ellipse cx="94" cy="299" rx="13" ry="13" fill={PEAU} />
                {[83.5, 89.5, 95.5, 101.5].map((x, i) => (
                  <rect
                    key={x}
                    x={x - 2.8}
                    y="303"
                    width="5.6"
                    height={i === 0 ? 15 : i === 3 ? 17 : 20}
                    rx="2.8"
                    fill={PEAU}
                  />
                ))}
                <rect
                  x="103"
                  y="286"
                  width="6"
                  height="16"
                  rx="3"
                  fill={PEAU}
                  transform="rotate(-35 105 290)"
                />
              </>
            )}
            {main === 'index' && (
              <>
                <ellipse cx="94" cy="300" rx="12" ry="11.5" fill={PEAU} />
                <rect x="91" y="304" width="6" height="26" rx="3" fill={PEAU} />
              </>
            )}
            {main === 'pouce' && (
              <>
                <ellipse cx="94" cy="300" rx="12" ry="11.5" fill={PEAU} />
                <rect x="84" y="304" width="7.5" height="17" rx="3.7" fill={PEAU} />
                <path d="M88 297 H102 M88 302 H102" stroke={PEAU_OMBRE} strokeWidth="1.2" />
              </>
            )}
          </g>
        </g>
      </g>
    </svg>
  );
}
