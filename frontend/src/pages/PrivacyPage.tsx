import { useContext } from "react";
import { Link } from "react-router";
import Navbar from "../components/Navbar";
import { AuthContext } from "../Context/AuthContext";

// Keep in step with docs/PRIVACY.md.
const providers = [
  ["Google Gemini", "If AI features are on: your saved text (titles, notes, tags, intent and \"why\", page descriptions), your searches and your questions to Ask Archive, with earlier messages in the same conversation."],
  ["Cloudinary", "Images you upload, and copies of images you paste or save by their address. Anyone who has an image's direct link can open it."],
  ["MongoDB Atlas", "Our database: your username, a scrambled (hashed) password, everything you save, your comments, your settings and your browser's time zone."],
  ["Render", "Runs our server, so everything you send to or load from Archive passes through it, along with your IP address."],
  ["Vercel", "Delivers the website to your browser, so it sees your IP address and the pages you open. Your saves do not go through it."],
] as const;

const PrivacyPage = () => {
  const { theme } = useContext(AuthContext);
  return <>
    <Navbar />
    <main className="w-full max-w-2xl px-6 pt-36 pb-20 leading-relaxed">
      <h1 className="font-advercase text-4xl mb-4">Privacy</h1>
      <p>What Archive does with what you save, and which companies receive it.</p>

      <h2 className="mt-8 mb-2 text-xl font-semibold">AI features are your choice</h2>
      <p>Search by meaning and Ask Archive send your saved text and your questions to Google's Gemini API. This includes private items, and happens in the background when you save or edit something.</p>
      <p className="mt-3">We use Gemini's free tier. Under <a className="underline" href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noreferrer">Google's terms</a>, Google may use this content to improve its products, and people at Google may read it. Please don't save passwords or other sensitive information.</p>
      <p className="mt-3">You can turn AI features off when you sign up, or at any time in Settings. We then stop sending your content to Gemini and delete the search data we made from it. Normal search still works. Turning them off can't take back what Google has already received.</p>

      <h2 className="mt-8 mb-2 text-xl font-semibold">Who receives what</h2>
      <dl>
        {providers.map(([name, receives]) => <div key={name} className={`border-t py-3 ${theme === "dark" ? "border-white/20" : "border-gray-300"}`}>
          <dt className="font-semibold">{name}</dt><dd>{receives}</dd>
        </div>)}
      </dl>
      <p className="mt-3">When you save a link, our server visits that page to fetch its title, description and preview image. It works out the main colors of that image, or of one you upload, so that you can search by color, and does not send them to anyone. Previews from sites such as YouTube, X, Instagram, Pinterest and Spotify load from those sites, which can then see your IP address.</p>

      <p className="mt-3">When you save the address of an image, we copy the image to our storage at Cloudinary and keep its original address. The preview you see before saving loads from the original site, which can then see your IP address. The copy is deleted when you delete the item or your account.</p>

      <h2 className="mt-8 mb-2 text-xl font-semibold">Apps you connect</h2>
      <p>You can let an AI assistant, such as Claude Code, use your archive by giving it an access token from Settings. No app has access until you do.</p>
      <p className="mt-3">An app with a token can read everything you saved, including private items: titles, links, notes, tags, intent and "why", page descriptions, your Revisit list and your trails. It passes what it reads to the company behind it, whose own terms apply. This does not depend on the AI features setting. If you allow saving, it can also add private items. It can't edit, delete or publish anything, and it can't see your password, your uploaded images or your Ask Archive conversations.</p>
      <p className="mt-3">You can revoke a token in Settings at any time, and changing your password revokes all of them. That ends the app's access straight away, but can't take back what it has already read. We keep each token's name, a scrambled (hashed) copy, its first few characters, and when it was created and last used, until you delete your account.</p>

      <h2 className="mt-8 mb-2 text-xl font-semibold">Your data</h2>
      <p>Your saves are private unless you make them public and then share your board or publish a trail with them in it. Anyone with the link can read a shared board or a published trail, including your username and the notes on what you made public. You can download a copy in Settings and delete any item. Your Ask Archive conversations are deleted 30 days after the last message.</p>
      <p className="mt-3">You can also delete your whole account in Settings. This can't be undone. You are signed out everywhere, connected apps lose access, and your public board and trails disappear straight away. We then delete your saves, uploaded and copied images, stars, comments, conversations with AI, search data, the pairs you marked as not related, your trails, your access tokens, your board with every comment on it, and finally your username and password, usually within a few minutes. If something goes wrong, we keep retrying. If Cloudinary fails to delete an image, we retry for about a week, and after that it has to be removed by hand.</p>
      <p className="mt-3">A few things are not removed: tag names that other people's saves also use, which are not linked to you; and what other companies have already received, such as text sent to Google. We also keep your old account number and the deletion date for 60 days, so that we can delete the account again if a backup is restored.</p>
      <p className="mt-3">Archive has no automatic database backups. We make backups by hand before some updates and keep them for up to 30 days, after which they are deleted. A deleted account may remain in those backups until they expire.</p>

      <Link to="/" className="mt-8 inline-block text-accent-ink underline">Back to Archive</Link>
    </main>
  </>;
};

export default PrivacyPage;
