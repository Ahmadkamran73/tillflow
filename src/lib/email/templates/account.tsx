import { Button, Layout, P, Small } from "../layout";
import type { Template } from "../template";

export const welcome: Template<{ businessName: string; dashboardUrl: string }> = {
  subject: () => "Welcome to Tillflow POS",
  render: (p) => (
    <Layout preview="Your Tillflow POS account is ready." title="Welcome to Tillflow POS">
      <P>Hello,</P>
      <P>
        {p.businessName} is set up. Add your products, pair your first till and make a test sale.
        Everything you need is in the back office.
      </P>
      <Button href={p.dashboardUrl}>Open the back office</Button>
      <Small>Your free trial has started. We will email you before it ends.</Small>
    </Layout>
  ),
};

export const verifyEmail: Template<{ confirmUrl: string }> = {
  subject: () => "Confirm your Tillflow account",
  render: (p) => (
    <Layout preview="Confirm your email address." title="Confirm your email address">
      <P>Please confirm your email address to finish creating your Tillflow account.</P>
      <Button href={p.confirmUrl}>Confirm email address</Button>
      <Small>If the button does not work, copy this link into your browser: {p.confirmUrl}</Small>
      <Small>If you did not sign up, you can ignore this email.</Small>
    </Layout>
  ),
};

export const staffInvite: Template<{
  businessName: string;
  inviterName: string;
  role: string;
  acceptUrl: string;
}> = {
  subject: () => "You have been invited to Tillflow POS",
  render: (p) => (
    <Layout preview="You have been invited to join a business." title="You have been invited">
      <P>
        {p.inviterName} has invited you to join {p.businessName} on Tillflow POS as {p.role}.
      </P>
      <Button href={p.acceptUrl}>Accept the invitation</Button>
      <Small>If the button does not work, copy this link into your browser: {p.acceptUrl}</Small>
      <Small>If you were not expecting this, you can ignore this email.</Small>
    </Layout>
  ),
};

export const accountClosureRequested: Template<{
  businessName: string;
  eraseOn: string;
  privacyUrl: string;
}> = {
  subject: () => "Closing your Tillflow account",
  render: (p) => (
    <Layout preview="Your account will close in 30 days." title="Closing your account">
      <P>
        A request to close {p.businessName} was made. The business is read-only from now on: you can
        sign in, look at your data and download it, but no new sales can be recorded.
      </P>
      <P>
        On {p.eraseOn} we will erase the personal data (customers, staff names and PINs, logins).
        Sales, VAT and billing records are kept for six years, as Irish law requires, and then
        deleted.
      </P>
      <Button href={p.privacyUrl}>Download your data or cancel</Button>
      <Small>If you did not ask for this, cancel it now and change your password.</Small>
    </Layout>
  ),
};

export const accountClosureReminder: Template<{
  businessName: string;
  eraseOn: string;
  privacyUrl: string;
}> = {
  subject: () => "Your Tillflow account closes soon",
  render: (p) => (
    <Layout preview="Last chance to download your data." title="Your account closes on schedule">
      <P>
        {p.businessName} will be closed and its personal data erased on {p.eraseOn}. Download your
        data before then, or cancel the closure if you changed your mind.
      </P>
      <Button href={p.privacyUrl}>Download or cancel</Button>
    </Layout>
  ),
};

export const accountClosed: Template<{ businessName: string }> = {
  subject: () => "Your Tillflow account is closed",
  render: (p) => (
    <Layout preview="Personal data has been erased." title="Your account is closed">
      <P>
        {p.businessName} is closed and its personal data has been erased. Sales, VAT and billing
        records are kept for six years, as Irish law requires, and then deleted.
      </P>
      <Small>You will not hear from us again about this account.</Small>
    </Layout>
  ),
};
