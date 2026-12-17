import { expect, type Locator, type Page } from '@playwright/test';

/** Vitesse de frappe (ms entre deux caractères). SIGP_FRAPPE=40 pour accélérer. */
const DELAI_FRAPPE = Number(process.env['SIGP_FRAPPE'] ?? 90);
/** Pause de lecture après une étape importante (ms). */
const PAUSE = Number(process.env['SIGP_PAUSE'] ?? 1500);

export const MOT_DE_PASSE_DEMO = 'Patrimoine-Dev-2026';

export const COMPTES = {
  directeur: 'k.traore',
  gestionnaire: 'a.bamba',
  financiere: 'm.ouedraogo',
  adminFonctionnelle: 'f.konate',
} as const;

/** Suffixe unique pour que chaque exécution crée de nouveaux enregistrements. */
export const suffixe = (): string => Date.now().toString(36).toUpperCase().slice(-5);

export async function pause(page: Page, ms = PAUSE): Promise<void> {
  await page.waitForTimeout(ms);
}

/**
 * Bandeau fixe en haut de l'écran : indique au spectateur l'étape en cours.
 * Réinjecté à chaque appel (survit aux changements de page).
 */
export async function bandeau(page: Page, etape: string, detail = ''): Promise<void> {
  await page.evaluate(
    ([e, d]) => {
      let el = document.getElementById('sigp-bandeau-demo');
      if (!el) {
        el = document.createElement('div');
        el.id = 'sigp-bandeau-demo';
        el.setAttribute(
          'style',
          [
            'position:fixed',
            'left:50%',
            'bottom:18px',
            'transform:translateX(-50%)',
            'z-index:2147483647',
            'background:#0f172a',
            'color:#fff',
            'padding:12px 22px',
            'border-radius:12px',
            'font:15px/1.4 system-ui,sans-serif',
            'box-shadow:0 8px 30px rgba(0,0,0,.35)',
            'max-width:80vw',
            'pointer-events:none',
            'border-left:6px solid #f59e0b',
          ].join(';'),
        );
        document.body.appendChild(el);
      }
      el.innerHTML = `<strong>${e}</strong>${d ? `<br><span style="opacity:.8;font-size:13px">${d}</span>` : ''}`;
    },
    [etape, detail] as const,
  );
}

/** Met un cadre orange autour de l'élément manipulé (le temps de l'action). */
async function surligner(cible: Locator): Promise<void> {
  await cible.evaluate((el) => {
    (el as HTMLElement).style.outline = '3px solid #f59e0b';
    (el as HTMLElement).style.outlineOffset = '2px';
  });
}

/** Timeout court : après un clic qui change de page, l'élément n'existe plus (pas d'attente). */
async function desurligner(cible: Locator): Promise<void> {
  await cible
    .evaluate(
      (el) => {
        (el as HTMLElement).style.outline = '';
      },
      undefined,
      { timeout: 1000 },
    )
    .catch(() => undefined);
}

/** Saisie visible, caractère par caractère. */
export async function taper(cible: Locator, texte: string): Promise<void> {
  await cible.scrollIntoViewIfNeeded();
  await surligner(cible);
  await cible.click();
  await cible.fill('');
  await cible.pressSequentially(texte, { delay: DELAI_FRAPPE });
  await desurligner(cible);
}

export async function choisir(cible: Locator, valeur: { label: string } | { index: number }): Promise<void> {
  await cible.scrollIntoViewIfNeeded();
  await surligner(cible);
  await cible.selectOption(valeur);
  await desurligner(cible);
}

export async function cliquer(cible: Locator): Promise<void> {
  await cible.scrollIntoViewIfNeeded();
  await surligner(cible);
  await cible.page().waitForTimeout(400);
  await cible.click();
  await desurligner(cible);
}

/** Connexion Keycloak, saisie visible. Déconnecte d'abord si une session est ouverte. */
export async function connexion(page: Page, compte: string): Promise<void> {
  await page.goto('/');
  await page.locator('#username').waitFor();
  await bandeau(page, `Connexion de ${compte}`, 'Écran d’authentification Keycloak (SSO OIDC)');
  await taper(page.locator('#username'), compte);
  await taper(page.locator('#password'), MOT_DE_PASSE_DEMO);
  await cliquer(page.locator('#kc-login'));
  await page.getByRole('button', { name: 'Accueil', exact: true }).first().waitFor({ timeout: 30_000 });
  await bandeau(page, `Connecté : ${compte}`);
  await pause(page);
}

const MAILPIT = process.env['SIGP_MAILPIT'] ?? 'http://localhost:8025';

/** Attend dans Mailpit un e-mail pour ce destinataire dont le sujet contient le texte donné. */
export async function attendreCourriel(
  page: Page,
  destinataire: string,
  sujet: string,
): Promise<{ HTML: string; Text: string }> {
  for (let i = 0; i < 30; i++) {
    const r = await page.request.get(
      `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${destinataire}"`)}`,
    );
    const { messages } = (await r.json()) as { messages: { ID: string; Subject: string }[] };
    const m = messages.find((x) => x.Subject.includes(sujet));
    if (m) {
      return (await (await page.request.get(`${MAILPIT}/api/v1/message/${m.ID}`)).json()) as {
        HTML: string;
        Text: string;
      };
    }
    await page.waitForTimeout(1000);
  }
  throw new Error(`Aucun e-mail « ${sujet} » pour ${destinataire}`);
}

/**
 * Connexion d'un client inscrit en libre-service : à la 1re connexion, Keycloak exige la
 * vérification de l'adresse ; le lien est lu dans Mailpit et suivi.
 */
export async function connexionClient(
  page: Page,
  email: string,
  motDePasse: string,
  titre?: string,
): Promise<void> {
  await page.context().clearCookies();
  await page.goto('/');
  await page.locator('#username').waitFor();
  if (titre) await bandeau(page, titre, email);
  await taper(page.locator('#username'), email);
  await taper(page.locator('#password'), motDePasse);
  await cliquer(page.locator('#kc-login'));
  const tableau = page.getByRole('button', { name: 'Accueil', exact: true }).first();
  const verification = page.getByText(/vérifi|verify/i).first();
  await Promise.race([tableau.waitFor({ timeout: 30_000 }), verification.waitFor({ timeout: 30_000 })]);
  if (!(await tableau.isVisible())) {
    await bandeau(page, 'Vérification de l’adresse e-mail', 'Lien de confirmation reçu par e-mail');
    const courriel = await attendreCourriel(page, email, '');
    const lien = /https?:\/\/[^\s"<>]+login-actions\/action-token[^\s"<>]+/.exec(courriel.Text)?.[0];
    if (!lien) throw new Error('Lien de vérification introuvable dans l’e-mail.');
    await page.goto(lien.replaceAll('&amp;', '&'));
    const continuer = page.getByRole('link', { name: /continuer|back to application|retour/i });
    if (await continuer.isVisible({ timeout: 5000 }).catch(() => false)) await continuer.click();
    await tableau.waitFor({ timeout: 30_000 });
  }
}

/** Équipe Burinfort : ce compte n'a pas d'espace client, il arrive directement sur la console. */
export async function connexionExploitation(page: Page): Promise<void> {
  await page.context().clearCookies();
  await page.goto('/');
  await page.locator('#username').waitFor();
  await taper(page.locator('#username'), 'equipe.burinfort');
  await taper(page.locator('#password'), MOT_DE_PASSE_DEMO);
  await cliquer(page.locator('#kc-login'));
  await page.getByRole('heading', { name: 'Vue d’ensemble' }).waitFor({ timeout: 30_000 });
}

export async function deconnexion(page: Page): Promise<void> {
  await page.context().clearCookies();
}

/** Ouvre un écran par le menu latéral, ou par une carte de l'entrée `rubrique`. */
export async function menu(page: Page, rubrique: string | null, lien: string): Promise<void> {
  const entree = (nom: string) => page.locator('.nav-simple').getByRole('button', { name: nom, exact: true });
  if (rubrique) {
    await cliquer(entree(rubrique));
    const replie = page.locator('details.rubrique-groupe:not([open]) > summary');
    const carte = page
      .locator('.rubrique-cartes button')
      .filter({ has: page.getByText(lien, { exact: true }) });
    if (!(await carte.isVisible().catch(() => false)) && (await replie.count()) > 0) {
      await cliquer(replie.first());
    }
    await cliquer(carte);
  } else {
    await cliquer(entree(lien));
  }
  await page.waitForTimeout(800);
}

/**
 * Message de confirmation (toast éphémère) : on le laisse lire s'il apparaît, sans en faire
 * la preuve — chaque parcours vérifie ensuite l'enregistrement dans la liste ou la fiche.
 */
export async function attendreMessage(page: Page, texte: string | RegExp): Promise<void> {
  await page
    .getByText(texte)
    .first()
    .waitFor({ timeout: 5000 })
    .catch(() => undefined);
}

/** Erreur affichée par l'application : fait échouer le parcours avec le message réel. */
export async function sansErreur(page: Page): Promise<void> {
  const erreur = page.locator('.flash-erreur, .alerte-erreur, [role=alert]').filter({ visible: true });
  if ((await erreur.count()) > 0) {
    expect.soft(await erreur.first().innerText()).toBe('');
  }
}
