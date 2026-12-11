/**
 * SIGP — smoke perf (ENF-PERF-02 / ENF-ERG-04)
 * Cibles: p95 < 2s listes/fiches ; recherche p95 < 1s (idéal).
 *
 * Usage (Docker) :
 *   docker run --rm --network host -v "%CD%/infra/k6:/scripts" grafana/k6 run /scripts/biens-smoke.js
 * Variables :
 *   API_BASE (défaut http://host.docker.internal:3300)
 *   KEYCLOAK (défaut http://host.docker.internal:8080/realms/sigp)
 *   USER / PASS / CLIENT_ID / ENTITE_ID / VUS / DUREE
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const API_BASE = __ENV.API_BASE || 'http://host.docker.internal:3300';
const KEYCLOAK = __ENV.KEYCLOAK || 'http://host.docker.internal:8080/realms/sigp';
const USER = __ENV.USER || 'k.traore';
const PASS = __ENV.PASS || 'Patrimoine-Dev-2026';
const CLIENT_ID = __ENV.CLIENT_ID || 'sigp-test';
const ENTITE_ID = __ENV.ENTITE_ID || '20000000-0000-0000-0000-000000000001';
const VUS = Number(__ENV.VUS || 10);
const DUREE = __ENV.DUREE || '30s';

const latListe = new Trend('sigp_biens_liste_ms', true);
const latRecherche = new Trend('sigp_biens_recherche_ms', true);
const latSante = new Trend('sigp_sante_ms', true);

export const options = {
  scenarios: {
    smoke: {
      executor: 'constant-vus',
      vus: VUS,
      duration: DUREE,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.05'],
    sigp_biens_liste_ms: ['p(95)<2000'],
    sigp_biens_recherche_ms: ['p(95)<1000'],
    sigp_sante_ms: ['p(95)<500'],
  },
};

export function setup() {
  const corps = {
    grant_type: 'password',
    client_id: CLIENT_ID,
    username: USER,
    password: PASS,
  };
  const res = http.post(`${KEYCLOAK}/protocol/openid-connect/token`, corps, {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  if (res.status !== 200) {
    throw new Error(`Keycloak token HTTP ${res.status}: ${res.body}`);
  }
  const jeton = res.json('access_token');
  if (!jeton) throw new Error('access_token manquant');
  return { jeton };
}

function headers(jeton) {
  return {
    Authorization: `Bearer ${jeton}`,
    'X-Entite-Id': ENTITE_ID,
    Accept: 'application/json',
  };
}

export default function (data) {
  const h = headers(data.jeton);

  let r = http.get(`${API_BASE}/sante`, { tags: { name: 'sante' } });
  latSante.add(r.timings.duration);
  check(r, { 'sante 200': (x) => x.status === 200 });

  r = http.get(`${API_BASE}/api/v1/biens?page=1&taille=50`, {
    headers: h,
    tags: { name: 'biens_liste' },
  });
  latListe.add(r.timings.duration);
  check(r, { 'liste 200': (x) => x.status === 200 });

  r = http.get(`${API_BASE}/api/v1/biens?page=1&taille=20&q=bureau`, {
    headers: h,
    tags: { name: 'biens_recherche' },
  });
  latRecherche.add(r.timings.duration);
  check(r, { 'recherche 200': (x) => x.status === 200 });

  sleep(0.3);
}
