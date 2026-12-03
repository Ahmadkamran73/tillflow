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
