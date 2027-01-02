This page covers local accounts, who can create an account, and single sign-on with OpenID Connect.

There are two ways to sign in, and you can use both at once.

## Local Accounts

- Email and password, stored in BookShelf.
- Five failed attempts lock the account for 15 minutes.
- Password reset by email needs SMTP.

## Profile Photo

- In **My Account**, **Change photo** picks a JPG, PNG, WebP or GIF up to 10 MB; it is cropped to a centred square automatically. **Remove photo** goes back to your initial.
- The photo appears in the top bar and in the admin's user list. Each person manages only their own photo.

## Interface Language

- English or Italian. The first visit follows the browser's language; any other language shows English.
- Switch it in the account menu (**Language**) or at the bottom of the sign-in page. The choice is kept in this browser.
- Translated so far: sidebar, top bar, account menu, sign-in page, dashboard, books list, book page and edit form, What's New, series, authors and narrators, statistics, reading goals, account pages and all admin pages. Other pages (shelves, search, recommendations, import and export, the reader, tags, genres, formats and statuses, sign-up, setup and password reset), and messages from the server, are still in English.

## Single Sign-On

- OpenID Connect through an identity provider such as Authentik, Keycloak, Google or GitHub.
- Each provider appears as a button on the sign-in page.

## Who Can Create an Account

Under **Admin → Settings → Users**:

- **Allow Public Signup** - anyone can use the sign-up page
- **Require Email Verification** - new accounts confirm their email first
- **Require Admin Approval** - an admin approves each new account
- **Require Invite Code** - sign-up needs a code from **Admin → Invite Codes**
- **Default Role for New Users** - usually `member` (see [Members and Roles](sharing.md#members-and-roles))

## Single Sign-On (OpenID Connect)

Providers are added in the app at **Admin → Settings → SSO → Manage SSO Providers**. There are no environment variables for single sign-on, but `ORIGIN` must be your real public address, because the callback URL is built from it.

### What the Identity Provider Needs

1. Create an OpenID Connect (OAuth2) application for BookShelf in your provider.
2. Set its redirect URI (callback URL) to:

        https://bookshelf.example.com/auth/oidc/callback

    The provider settings page in BookShelf shows the exact URL for your server.

3. Note the **issuer URL**, **client ID** and **client secret**.
4. Make sure the token includes the user's email (scopes `openid profile email`, the default).

### What You Enter in BookShelf

- **Name**, **Issuer URL**, **Client ID**, **Client Secret**, and optionally the scopes, button color and icon. Presets exist for Google, GitHub, Authentik and Keycloak, and the page has setup steps for each.
- **Default role** for accounts this provider creates.
- **Auto-create users** - the first sign-in from someone new creates their account with the provider's default role. Admin approval still applies if it is on; the public sign-up switch and invite codes do not.
- **Required group** (optional) - only members of that group can sign in or link an account with this provider, admins included. **Groups claim** names the token field that lists groups; dotted paths such as `realm_access.roles` work.

### What Happens to Existing Local Accounts

- Nothing is merged automatically. If the provider's email matches an existing account (letter case ignored), the person is asked for that account's password once to link the two. After that, the provider button signs them straight in.
- Signed-in users can also link or unlink providers under **Account & settings → Security → Connected Accounts**.
- Accounts still waiting for approval, or not approved, cannot sign in through a provider.
- Removing someone from the required group stops new single sign-on sign-ins only. Their existing sessions and any local password keep working.

### Turning Off Password Sign-In (Optional)

Once single sign-on works, you can make it the only way in from the **Password sign-in** panel on the same page. It is off by default.

- It can only be turned off when at least one provider is enabled and your own account is linked to one. The confirm step lists accounts with no single sign-on link; they can't sign in until they link one or you turn passwords back on. Existing sessions are not ended.
- While it is off, the sign-in page shows only provider buttons, the last enabled provider can't be disabled or deleted, and nobody can remove their only single sign-on link.
- **Emergency sign-in URL:** the panel shows a secret URL (click Show or Copy) that brings the password form back for 15 minutes on that browser, for one sign-in. Keep it somewhere outside BookShelf, such as a password manager. Each use is logged and shown as "Last used". Your reverse proxy probably logs full URLs, so use **Rotate URL** after each use.
- E-reader catalogs (OPDS) still sign in with email and password, because they can't use single sign-on.
