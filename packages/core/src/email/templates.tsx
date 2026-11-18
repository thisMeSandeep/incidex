// Email templates (React Email). Plain layout and inline styles: email clients ignore most CSS.
import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Preview,
  Text,
} from "react-email";

const body = {
  backgroundColor: "#f4f4f5",
  fontFamily: "Helvetica, Arial, sans-serif",
};
const card = {
  backgroundColor: "#ffffff",
  margin: "32px auto",
  padding: "32px",
  maxWidth: "480px",
  borderRadius: "8px",
};
const button = {
  backgroundColor: "#18181b",
  color: "#ffffff",
  padding: "12px 20px",
  borderRadius: "6px",
  fontSize: "14px",
  textDecoration: "none",
};
const muted = { color: "#71717a", fontSize: "12px" };

function Layout({
  preview,
  children,
}: {
  preview: string;
  children: React.ReactNode;
}) {
  return (
    <Html>
      <Head />
      <Preview>{preview}</Preview>
      <Body style={body}>
        <Container style={card}>{children}</Container>
      </Body>
    </Html>
  );
}

export function InviteEmail(props: {
  inviterName: string;
  workspaceName: string;
  role: string;
  url: string;
}) {
  const { inviterName, workspaceName, role, url } = props;
  return (
    <Layout
      preview={`${inviterName} invited you to ${workspaceName} on Incidex`}
    >
      <Heading as="h1">Join {workspaceName} on Incidex</Heading>
      <Text>
        {inviterName} invited you to join <strong>{workspaceName}</strong> as a{" "}
        <strong>{role}</strong>.
      </Text>
      <Button href={url} style={button}>
        Accept invite
      </Button>
      <Text>Or open this link: {url}</Text>
      <Hr />
      <Text style={muted}>
        The link works once and expires in 7 days. If you did not expect this
        invite, you can ignore this email.
      </Text>
    </Layout>
  );
}

/** Sent instead of a confirmation when someone signs up with an address that has an account. */
export function AlreadyRegisteredEmail(props: { name: string; url: string }) {
  const { name, url } = props;
  return (
    <Layout preview="You already have an Incidex account">
      <Heading as="h1">You already have an account</Heading>
      <Text>
        Hi {name}, someone (probably you) tried to sign up for Incidex with this
        address, but it already has an account. Log in instead, with your
        password or with GitHub if that is how you signed up.
      </Text>
      <Button href={url} style={button}>
        Log in
      </Button>
      <Hr />
      <Text style={muted}>
        If this was not you, you can ignore this email. Nothing was changed.
      </Text>
    </Layout>
  );
}

export function VerifyEmail(props: { name: string; url: string }) {
  const { name, url } = props;
  return (
    <Layout preview="Confirm your email address for Incidex">
      <Heading as="h1">Confirm your email</Heading>
      <Text>
        Hi {name}, confirm this address to finish creating your Incidex account.
      </Text>
      <Button href={url} style={button}>
        Confirm email
      </Button>
      <Text>Or open this link: {url}</Text>
      <Hr />
      <Text style={muted}>
        If you did not sign up for Incidex, you can ignore this email.
      </Text>
    </Layout>
  );
}
