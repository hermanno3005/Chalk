import { DoneButton, Sheet } from './overlay';

const contact = 'chalk@hermann-aust.com';

/** What Chalk keeps and who can see it. Keep it true: change it with whatever it describes. */
export function PrivacySheet() {
  return (
    <Sheet title="Privacy" trailing={<DoneButton />}>
      <div class="form prose">
        <h3>What is kept</h3>
        <p>What you log, with your gyms, goals and settings. The name you were invited under. The public half of your passkey. For each device you sign in on, its kind and when it was last used.</p>
        <p>Heart rates can say something about your health. Entering them is up to you.</p>
        <p>It is used to show you your own training, and for nothing else. There are no ads, no tracking and no statistics. The one cookie keeps you signed in.</p>
        <h3>Where</h3>
        <p>On your devices, and in a database at Cloudflare, which runs Chalk’s servers. The database is in North America. Cloudflare sees the address your connection comes from, as any server does.</p>
        <h3>Who can see it</h3>
        <p>You, and whoever you give the link under Access for Claude, which is off until you make one. The person who runs Chalk sees your name and when you last used it. The app shows them none of your training, but with access to the database they could read it.</p>
        <h3>How long</h3>
        <p>Until you delete it. Delete account in Settings removes your record, its nightly backups, your passkeys and your devices’ access at once. So does being removed by the person who runs Chalk. Cloudflare can put the database back to an earlier day for up to 30 days, after which nothing is left. Another device keeps its own copy until you sign out on it.</p>
        <h3>Your rights</h3>
        <p>Make a backup in Settings gives you a copy of everything you logged. You can correct or delete it there yourself. For anything else, or to object, write to <a href={`mailto:${contact}`}>{contact}</a>. You can also complain to a data protection authority.</p>
      </div>
    </Sheet>
  );
}
