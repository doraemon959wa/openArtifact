import type { Messages } from '../i18n/messages.ts'
import type { LoginProvider } from '../auth/open-artifact-auth.ts'
import { html, type SafeHtml } from './html.ts'
import { PageShell } from './page-shell.ts'

const AGENTS_ON_STAGE = ['Claude Code', 'Codex', 'Cursor', 'Gemini CLI']
const SIGN_IN_CODE_DIGITS = 6
/** Bar heights of the little chart in the product shot, as fractions of its height. */
const SHOT_BARS = [0.42, 0.58, 0.5, 0.74, 0.66, 0.92]

// Brand marks as their owners publish them; the icon set has neither.
const PROVIDER_MARKS: Record<string, SafeHtml> = {
  github: html`<svg class="login-provider__mark" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>`,
  google: html`<svg class="login-provider__mark" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`,
}

/** The invite a person followed to the login page. */
export interface LoginInvitation {
  inviterName: string
  workspaceName: string
  /** The address an email invite was sent to; null for a link anyone may use. */
  email: string | null
}

export class LoginPage {
  /** `nextPath` is where to land after sign-in; only same-site paths are accepted. */
  static render(m: Messages, providers: LoginProvider[], nextPath: string, invitation: LoginInvitation | null = null, emailSignInEnabled = true): Response {
    const showEmailForm = emailSignInEnabled || providers.length === 0
    // Every provider button is outlined when the email form is present; in SSO-only mode, the provider button is primary.
    const providerVariant = showEmailForm ? html`` : html` data-variant="primary"`
    const providerButtons = providers.map(provider =>
      html`<button type="button" class="xxd-btn login-provider"${providerVariant} data-block data-provider-id="${provider.providerId}" data-provider-kind="${provider.kind}">${PROVIDER_MARKS[provider.providerId] ?? PageShell.icon('LockKeyhole')}${m.login.signInWith(provider.label ?? m.login.companySso)}</button>`)
    const body = html`<div class="login-page">
  <section class="login-story" data-theme="dark">
    ${PageShell.brandLink()}
    <div class="login-story__pitch">
      ${LoginPage.#productShot(m)}
      <h1 class="xxd-text" data-variant="display">${m.login.story.headlineFirst}<br>${m.login.story.headlineSecond}</h1>
      <p class="xxd-text" data-variant="secondary">${m.login.story.pitch}</p>
      <div class="xxd-cluster">${AGENTS_ON_STAGE.map(agent => html`<span class="xxd-badge">${PageShell.icon('Bot', 14)}${agent}</span>`)}</div>
    </div>
    <footer class="xxd-text" data-variant="caption">${m.login.story.storage}</footer>
  </section>
  <main class="login-panel" id="main" tabindex="-1">
    <div class="login-panel__locale">${PageShell.localeSwitch(m)}</div>
    <div class="xxd-auth login-card" data-next-path="${nextPath}">
      <h2 class="xxd-auth__name">${m.login.heading}</h2>
      ${invitation ? LoginPage.#invitationBanner(m, invitation) : showEmailForm ? html`<p class="xxd-auth__line" data-email-step-intro>${m.login.intro}</p>` : ''}
      ${nextPath !== '/' && !invitation ? html`<div class="xxd-banner login-gate" data-size="sm" role="status">${PageShell.icon('Lock')}<p class="xxd-banner__text">${m.login.returnsToPage}</p></div>` : ''}
      <div class="xxd-banner" data-tone="danger" id="login-error" role="alert" hidden>${PageShell.icon('TriangleAlert')}<p class="xxd-banner__text" data-error-text></p></div>
      ${
        showEmailForm
          ? html`<form id="email-step" data-xxd-validate>
        ${providers.length > 0 ? html`${providerButtons}<div class="xxd-auth__or">${m.login.orWithEmail}</div>` : ''}
        <div class="xxd-field">
          <label class="xxd-label" for="login-email">${m.login.emailLabel}</label>
          <input id="login-email" class="xxd-input" name="email" type="email" autocomplete="email" required placeholder="name@example.com" data-error-required="${m.login.errorRequired}" data-error-type="${m.login.errorInvalid}" data-error-not-admitted="${m.login.errorNotAdmitted}">
        </div>
        <button type="submit" class="xxd-btn" data-variant="primary" data-block>${m.login.sendCode}</button>
      </form>
      <form id="code-step" hidden>
        <p class="xxd-auth__line">${m.login.codeSentTo(html`<strong class="login-card__address" data-sent-to></strong>`)} · <button type="button" class="xxd-link" data-change-email>${m.login.changeEmail}</button></p>
        <div class="login-code">
          <div class="login-code__cells" aria-hidden="true">${Array.from({ length: SIGN_IN_CODE_DIGITS }, () => html`<span class="login-code__cell"></span>`)}</div>
          <input id="login-code" class="login-code__input" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="${SIGN_IN_CODE_DIGITS}" aria-label="${m.login.codeLabel}" required>
        </div>
        <div class="login-code__resend"><span>${m.login.noMail}</span><button type="button" class="xxd-link" data-resend></button></div>
      </form>`
          : html`<div class="xxd-stack login-providers">${providerButtons}</div>`
      }
    </div>
  </main>
</div>`
    return PageShell.render({ m, title: m.login.pageTitle, body, scripts: ['login.js'] })
  }

  // What the product is, shown rather than told: a page an agent published, a comment pinned on it for the agent.
  static #productShot(m: Messages): SafeHtml {
    const { shot } = m.login.story
    return html`<div class="login-shot" aria-hidden="true">
  <div class="login-shot__window">
    <div class="login-shot__bar"><span class="login-shot__dots"><i></i><i></i><i></i></span><b>${shot.title}</b><span class="login-shot__share">${shot.share}</span></div>
    <div class="login-shot__page">
      <span class="login-shot__h"></span><span class="login-shot__line"></span><span class="login-shot__line" data-short></span>
      <span class="login-shot__chart">${SHOT_BARS.map(height => html`<i style="--h: ${String(height)}"></i>`)}</span>
      <span class="login-shot__pin">1</span>
    </div>
  </div>
  <div class="login-shot__comment"><span class="login-shot__avatar">L</span><div><p>${shot.comment}</p><span class="login-shot__for-agent">${shot.forAgent}</span></div></div>
  <div class="login-shot__toast"><span class="login-shot__check">✓</span>${shot.published}</div>
</div>`
  }

  static #invitationBanner(m: Messages, invitation: LoginInvitation): SafeHtml {
    const howToJoin = invitation.email === null ? m.login.invitation.joinAfterSignIn : html`${m.login.invitation.joinAs(html`<strong>${invitation.email}</strong>`)}`
    return html`<div class="xxd-banner" data-size="sm" role="status">${PageShell.icon('UserPlus')}<div>
  <p class="xxd-banner__title">${m.login.invitation.title({ inviter: invitation.inviterName, workspace: invitation.workspaceName })}</p>
  <p class="xxd-banner__text">${howToJoin}</p>
</div></div>`
  }
}
