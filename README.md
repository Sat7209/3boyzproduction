# 3Boyz Production

The public site uses a vanilla JavaScript frontend with a Node.js backend. The HTML file remains the semantic document shell used by browsers and assistive technology.

## Local setup

1. Install Node.js 20 or newer and PostgreSQL.
2. Create the local database, for example: `CREATE DATABASE "3boyz_production";`
3. Copy `.env.example` to `.env` and set `DATABASE_URL` to the database you created.
4. Enter the Zoho SMTP hostname shown in Zoho Mail account settings, your Zoho mailbox username, a Zoho app-specific SMTP password, the verified `SMTP_FROM` address, and set `ADMIN_NOTIFICATION_EMAILS=info@3boyzproduction.com` for website lead alerts.
5. Run `npm.cmd install`, then `npm.cmd start` in PowerShell. If Node was just installed, restart VS Code first so its terminal has the updated `PATH`.
6. Visit `http://127.0.0.1:8080/`.

To run the visual site without configuring PostgreSQL yet, use `npm.cmd run preview` in PowerShell and visit `http://127.0.0.1:8081/`. This preview serves the frontend only; enquiry submission returns a clear backend-unavailable message and does not save visitor data.

`SMTP_HOST` is intentionally not guessed: Zoho SMTP hostnames depend on the account data center. Use the exact hostname shown in your Zoho Mail settings. For Zoho SSL use port 465 with `SMTP_SECURE=true`; for STARTTLS use port 587 with `SMTP_SECURE=false`. Keep real credentials in `.env`; never commit or paste them into source control.

## Enquiry and notification workflow

The server validates and rate-limits submissions, checks a honeypot, and uses one PostgreSQL transaction to save the `NEW` enquiry, `EMAIL_ADMIN` / `EMAIL_CUSTOMER` notification events, and their delivery rows. A customer email is queued only when the visitor supplies one. The browser receives success only after PostgreSQL commits.

A background worker sends queued notifications through Zoho SMTP. It records delivery status, provider message ID, attempt count, timestamps, and safe error codes in `notification_deliveries`. Temporary failures retry automatically with backoff; deliveries that exhaust their attempts can be re-queued after fixing configuration with `npm.cmd run retry:emails`. Admin alerts use the configured fixed sender, never the visitor as `From`; a supplied visitor email is used as `Reply-To`.

Each submitted enquiry queues a lead alert for every address in `ADMIN_NOTIFICATION_EMAILS`, with the lead's phone number in the subject and enquiry details in the body. If the visitor supplies an email address, they also receive a thank-you confirmation that the team will contact them.

Use `npm.cmd run test:smtp` to verify Zoho SMTP connectivity and authentication without sending an email. Run the automated tests with `npm.cmd test`.

## Production work still required

Use a managed PostgreSQL database, enforce production-grade distributed rate limits, configure HTTPS and database TLS, backups and retention/deletion policy, and implement authenticated/authorized admin CMS screens for enquiries and delivery history. Configure verified business contact details, map location, logo, and approved portfolio photography before publishing.
