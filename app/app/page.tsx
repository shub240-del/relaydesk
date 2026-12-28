import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { staff, staffCookie } from "@/lib/auth";
import { Workbench } from "../components/workbench";
export default async function App() {
  const user = await staff((await cookies()).get(staffCookie)?.value).catch(
    () => null,
  );
  if (!user) redirect("/sign-in");
  return (
    <Workbench
      uid={user.uid}
      district={user.district}
      viewer={user.role === "viewer"}
    />
  );
}
