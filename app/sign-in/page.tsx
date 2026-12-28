import Login from "../components/login";
import { configuredFirestore } from "@/lib/store";

export const dynamic = "force-dynamic";

export default function SignIn() {
  let available = false;
  try {
    available = Boolean(
      (process.env.FIREBASE_WEB_API_KEY ||
        process.env.FIREBASE_AUTH_EMULATOR_HOST) &&
      configuredFirestore(),
    );
  } catch {
    // Invalid server configuration must not expose credentials to the browser.
  }
  return <Login available={available} />;
}
