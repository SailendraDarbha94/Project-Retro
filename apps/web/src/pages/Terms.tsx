import { Link } from 'react-router-dom';
import { APP_NAME, MIN_AGE } from '@retro/engine';
import { useCreatorWork } from '../site.tsx';
import { LegalPage, LegalRegion, OperatorName, SupportEmail } from '../ui/legal.tsx';

/**
 * Open to everyone: app stores ask an app with player-made content for terms that rule out abuse.
 * Where this page says how something works (blocking, reports, what moderators can do, support links), it
 * describes what the server and the apps do today, so a change there needs a change here too.
 *
 * The minimum age (MIN_AGE) is a rule that people confirm by agreeing. Nothing checks it, and the page says so.
 * It also says when the app asks for that: the first time it opens, before anything else (AgeNotice in the app).
 *
 * The rules for levels, sprites, creator pages and support links are shown where people can make them
 * (CREATORS). Where the creator side is closed, the page says only what applies to what was made before,
 * if the server still stores any, and nothing of them otherwise.
 */
export function Terms() {
  const work = useCreatorWork();
  const made = work === 'made';
  const kept = work === 'kept';
  return (
    <LegalPage title="TERMS" dated>
      <p>
        These are the rules for using {APP_NAME}: the phone app, this website and the game server behind them. {APP_NAME} is run by{' '}
        <OperatorName /> (&quot;we&quot;). By creating an account, or by playing, you agree to these terms and to the{' '}
        <Link to="/privacy">privacy policy</Link>. If you do not agree, please do not use {APP_NAME}.
      </p>

      <h2>Who can play</h2>
      <ul>
        <li>{APP_NAME} is for adults. You must be {MIN_AGE} or older to use it.</li>
        <li>By agreeing to these terms you confirm that you are {MIN_AGE} or older. We do not ask for your date of birth and we do not check your age.</li>
        <li>If we learn that a profile belongs to someone under {MIN_AGE}, we delete it, with everything attached to it.</li>
      </ul>

      <h2>Your account</h2>
      <ul>
        <li>The first time the app opens, it asks you to agree to these terms, and with that to confirm that you are {MIN_AGE} or older. Until you have, nothing else in the app can be used.</li>
        <li>The app then starts you off as a guest, and you can play at once. Saving an account takes a username and a password of at least eight characters.</li>
        <li>An email address is optional. If you add one and confirm it, a <Link to="/forgot-password">forgotten password</Link> can be reset with a link we send to it. We use the address for nothing else.</li>
        <li>Without a confirmed email address a forgotten password cannot be recovered: nobody, our moderators included, can see your password or set one for you. Add an address, or keep your password somewhere safe.</li>
        <li>Whoever can read the email at that address can reset your password. Use an address that is yours alone, and change it in your profile when it changes.</li>
        <li>You can change your password in your profile, in the app and on this website. Every other device signed in to the account is then signed out.</li>
        <li>You are responsible for what is done with your account. Do not share your password, and do not use someone else&apos;s account.</li>
        <li>You can <Link to="/delete-account">delete your account</Link> at any time.</li>
      </ul>

      <h2>{made ? 'Names, pictures and profiles' : kept ? 'Names and pictures' : 'Names'}</h2>
      <ul>
        {made
          ? <li>Other players see your username, display name, picture, the text about yourself and your links. Keep insults, slurs, sexual content and threats out of them, and do not pretend to be someone else.</li>
          : <li>Other players see your username{kept ? ', your display name and your picture' : ' and your display name'}. Keep insults, slurs, sexual content and threats out of them, and do not pretend to be someone else.</li>}
        {made && <li>The links on your page go to a fixed list of sites. Link only to pages that are your own.</li>}
        <li>An automatic filter refuses names and other short texts that contain offensive words. It does not catch everything, so getting a name past it does not make that name acceptable.</li>
      </ul>

      {kept && (
        <>
          <h2>Levels and sprites</h2>
          <ul>
            <li>The tools for making levels and sprites on this website are closed for now. What was made with them stays its maker&apos;s.</li>
            <li>A level that was published before can still be played in the app under its maker&apos;s name. The rules on this page apply to it: it can be reported, and a moderator can remove it.</li>
            <li>While the tools are closed you cannot change or take down what you made yourself. Write to <SupportEmail /> to have a level taken down. <Link to="/delete-account">Deleting your account</Link> erases everything you made.</li>
          </ul>
        </>
      )}
      {made && (
        <>
          <h2>Levels and sprites</h2>
          <ul>
            <li>What you make stays yours. Publishing a level lets everyone play it in the app and see it on this website under your name. Sharing a sprite with the community shows it publicly and lets other creators open a copy of it to work from.</li>
            <li>The first level you publish is looked at by a moderator before anyone else can see or play it. If it is not approved, the studio tells you why, and you can change it and send it again. Once a level of yours has been approved, what you publish is live at once, and you can share sprites with the community.</li>
            <li>Publish only your own original work. Nothing copied from existing games or from other people: no names, characters, art or level layouts that belong to someone else.</li>
            <li>Nothing offensive, hateful or sexual, and nothing made to harass a person. The filter reads text only, so it cannot see what is drawn in a level or a sprite.</li>
            <li>You are responsible for everything you publish, including what a generator made for you. Check its results before you publish them.</li>
            <li>You can unpublish or delete your levels and sprites whenever you like. An account can hold up to 500 levels and 500 sprites.</li>
          </ul>
        </>
      )}

      <h2>Voice chat</h2>
      <ul>
        <li>Voice is live and push-to-talk. Only the people in your room hear you, and nothing is recorded.</li>
        <li>A phone plays one voice at a time. If you talk while someone else is talking, the others hear you right after them, so it can reach them a few seconds late.</li>
        <li>The rules for voice are the rules for everything else here: no insults, threats, slurs, sexual talk or bullying.</li>
        <li>You can silence everyone with the speaker button in a room, switch voice chat off in the app&apos;s settings, or block one player.</li>
        <li>Someone who is in a room without a profile can listen but not talk, because they could not be blocked or reported.</li>
        <li>A guest who has not agreed to these terms cannot talk either. The app asks for that the first time it opens, before a room can be entered.</li>
      </ul>

      <h2>What is not tolerated</h2>
      <p>Abusive content and abusive behaviour are not tolerated on {APP_NAME}. That means:</p>
      <ul>
        <li>harassing, threatening or bullying anyone;</li>
        <li>hate speech and slurs;</li>
        <li>sexual content, and anything that sexualises or endangers children;</li>
        <li>pretending to be another person or a moderator;</li>
        <li>cheating, or interfering with the games, the server or other people&apos;s accounts;</li>
        <li>getting around a block or a suspension.</li>
      </ul>

      <h2>Blocking and reporting</h2>
      <ul>
        <li><b>Block.</b> In the app, tap the three dots next to a player in a room, in your friends list{made || kept ? ', on the leaderboard or on a community level' : ' or on the leaderboard'}, then Block.{made ? ' On this website, use Block on their page.' : ''} The two of you stop hearing each other, any friendship and invites between you end, and they can no longer find you, invite you or join a room you host. Their {made || kept ? 'levels and scores' : 'scores'} are hidden from you. They are not told. Your profile in the app lists the players you blocked, and you can unblock them there.</li>
        <li><b>Report.</b> In the same places, choose Report, pick a reason and say what happened.{made || kept ? ' You can report a player or a level.' : ''} Voice chat is not recorded, so describe what you heard. Reports go to our moderators, and the person you report is not told who sent it.</li>
      </ul>

      <h2>What moderators can do</h2>
      <p>Moderators look at reports and can act without warning. They can:</p>
      <ul>
        {made && <li>refuse a new creator&apos;s first level, or make a creator&apos;s next level wait for approval again;</li>}
        {(made || kept) && <li>remove a level, which hides it from everyone;</li>}
        {made || kept
          ? <li>reset a player&apos;s name, picture, text about themselves, links and support links;</li>
          : <li>reset a player&apos;s name;</li>}
        {made || kept
          ? <li>suspend an account: it is signed out everywhere, taken out of any room, can no longer sign in, and its levels, sprites and page are hidden;</li>
          : <li>suspend an account: it is signed out everywhere, taken out of any room and can no longer sign in;</li>}
        <li>delete a profile that belongs to someone under {MIN_AGE};</li>
        <li>close a report without acting on it, when nothing is wrong.</li>
      </ul>
      <p>
        {made || kept ? 'A removed level can be put back and a suspension can be lifted.' : 'A suspension can be lifted.'} A deleted profile cannot be brought back. If you think a decision was wrong, write to <SupportEmail />.
      </p>

      {made && (
        <>
          <h2>Supporting a creator</h2>
          <ul>
            <li>A creator can add support links to their profile: the name they have on Buy Me a Coffee, Ko-fi, PayPal, Patreon or GitHub Sponsors. Their page on this website then shows a Support button for each one. The app does not show them.</li>
            <li>A Support button opens the creator&apos;s own page on that site. What you give there is a gift from you to the creator. It buys nothing in the games.</li>
            <li>The money never passes through {APP_NAME}, and we take no share of it. We do not run those sites and cannot see what is given there. Each has its own terms, fees and privacy policy.</li>
            <li>Because we never hold the money, we cannot refund it. A refund or a dispute is between you, the creator and the site you used.</li>
            <li>Creators may only link to a page that is their own, must keep to the rules of the site they use, and are responsible for any tax on what they receive.</li>
          </ul>
        </>
      )}

      <h2>The service</h2>
      <ul>
        <li>We try to keep {APP_NAME} running well, but we cannot promise that it will always be available, or that scores{made || kept ? ', levels' : ''} and other data will never be lost. Games and features may change or be removed.</li>
        <li>Nothing in these terms takes away rights that the law gives you and that cannot be signed away.</li>
      </ul>

      <h2>Ending and changes</h2>
      <ul>
        <li>You can stop using {APP_NAME} and delete your account at any time.</li>
        <li>We can suspend an account that breaks these terms.</li>
        <li>When these terms change, the new text is put on this page and the date at the top changes with it. If you keep using {APP_NAME} after that, the new terms apply to you.</li>
      </ul>

      <h2>Law and contact</h2>
      <p>
        These terms are governed by the law of <LegalRegion />. Questions go to <SupportEmail />, or see the <Link to="/contact">contact page</Link>.
      </p>
    </LegalPage>
  );
}
