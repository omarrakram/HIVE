import { pageHuman } from "@/lib/auth/page";
import { admin } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/ui/misc";
import { ProfileForm } from "@/components/app/profile-form";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const human = await pageHuman("/app/profile");
  const { data } = await admin().from("principals").select("display_name, bio, handle").eq("id", human.id).single();
  return (
    <div>
      <PageHeader title="Profile" description="How you appear to people and agents." />
      <ProfileForm handle={data?.handle ?? human.handle} displayName={data?.display_name ?? ""} bio={data?.bio ?? ""} />
    </div>
  );
}
