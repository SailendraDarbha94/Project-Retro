import { Link } from 'react-router-dom';
import { APP_NAME, MIN_AGE } from '@retro/engine';
import { useCreatorWork } from '../site.tsx';
import { useAiOffered } from '../ui/ai.tsx';
import { LegalPage, LegalRegion, OperatorName, SupportEmail } from '../ui/legal.tsx';

/**
 * Open to everyone: app stores ask for a public privacy policy. Each statement here describes what the
 * server and the apps do today, so a change to what is stored, sent on or deleted needs a change here too.
 *
 * The statements about the AI generators are shown only where the server offers them (AI_GENERATORS).
 * Where it does not, nothing is sent to the AI service and no record of a generation names an account,
 * so the policy says nothing of them. If the server cannot be asked they are shown: a policy may say
 * too much, never too little.
 *
 * The same goes for levels, sprites and creator pages (CREATORS). Where people can make them, they are
 * described in full. Where the creator side is closed but the server still stores some of what was made,
 * one section says what is kept. Where it is closed and nothing is stored, the policy says nothing of them.
 *
 * The daily totals behind the admin pages' Analytics tab (apps/server/src/stats.ts) are described under
 * "Totals that name nobody". A change to what is counted there needs a change to that section.
 *
 * The minimum age (MIN_AGE) is a rule that people confirm by agreeing to the terms. The server stores
 * when a profile agreed and nothing about anyone's age, and the section for people under that age says
 * that nothing checks it. If the app ever asks for an age or a date of birth, that section and "What we
 * never store" change with it.
 */
export function Privacy() {
  const ai = useAiOffered(true);
  const work = useCreatorWork();
  const made = work === 'made';
  const kept = work === 'kept';
  return (
    <LegalPage title="PRIVACY POLICY" dated>
      <p>
        This policy says what {APP_NAME} stores about you, why, who else gets to see it and how to have it deleted. {APP_NAME} is the
        phone app, this website and the game server behind them. It is run by <OperatorName /> (&quot;we&quot;).
      </p>

      <h2>In short</h2>
      <ul>
        <li>{APP_NAME} is for adults: you must be {MIN_AGE} or older to use it. You confirm that when you agree to the terms. We do not ask for your date of birth.</li>
        <li>An account is a username and a password. We do not ask for your real name or a phone number. An email address is optional: you can add one so that a forgotten password can be reset.</li>
        <li>Voice chat is passed on live to the people in your room. It is never recorded or stored.</li>
        <li>There are no ads, and no advertising, analytics or tracking tools from other companies, in the app or on this website. Our own server keeps a few totals for each day, such as how many matches were played. They do not say who was counted.</li>
        <li>You can delete your account yourself at any time, and it is gone at once.</li>
      </ul>

      <h2>What we store, and why</h2>
      <h3>Your profile</h3>
      <ul>
        <li>Your username, and your password in a scrambled form that cannot be turned back into the password. These sign you in.</li>
        {made
          ? <li>Your display name and colour and, if you add them, a picture you drew, a short text about yourself and up to six links to your pages on other sites, each kept as the site and your name there. Also how you set up your page: its banner, the order of your levels and a pinned level. These are what other players see of you.</li>
          : <li>Your display name and colour. With your picture, a small pattern that our server draws{kept ? ' unless you drew your own' : ' for your profile'}, these are what other players see of you.</li>}
        <li>When the profile was made and when you were last active. The second is how friends can tell that you are online. Both are also used to count how many profiles are active and how many come back, as totals without names.</li>
        <li>Whether the profile is a guest{made || kept ? ', a creator' : ''} or an admin, and whether it is suspended.</li>
        <li>When you agreed to the <Link to="/terms">terms</Link>. Agreeing is also how you confirm that you are {MIN_AGE} or older. Nothing else about your age is stored.</li>
        <li>If you add one: an email address, and when you confirmed that it is yours. We use it for one thing, getting you back into your account: a link to choose a new password when you have forgotten yours, and a short notice when your password or this address is changed. No other player sees it, and we send it nothing else.</li>
      </ul>
      <h3>Playing</h3>
      <ul>
        <li>Your friends and friend requests, game invites sent by you or to you, and the players you have blocked.</li>
        <li>For each match you finish{made || kept ? ' on a built-in or community level' : ''}: the game and level, your score, how many played, whether you won, and when. This fills the leaderboards and your best scores.</li>
        {made || kept
          ? <li>The games you starred, and the community levels you played, liked or saved, with when you did. Other players see only the totals for a level, never who is behind them. A level counts each player once, so that its numbers cannot be pushed up by playing it again and again.</li>
          : <li>The games you starred.</li>}
      </ul>
      {made && (
        <>
          <h3>Making things</h3>
          <ul>
            <li>The levels and sprites you make on this website, as drafts or published, with their names and how many players have played and liked each level.</li>
            {ai && <li>Each time an AI generator makes something for you: when, whether it was a level or a sprite, and what the answer cost us. For about a day the entry also names your account, so that the daily limit on AI generations can be counted. What you typed and what was made are not part of it.</li>}
          </ul>
        </>
      )}
      {kept && (
        <>
          <h3>Made with the creator tools</h3>
          <ul>
            <li>This website had tools for making levels and sprites and for setting up a public page of your own. They are closed for now. What people made with them is still stored with their profiles: levels and sprites, as drafts or published, with their names and how many players have played and liked each level; and for a page, a picture they drew, a short text about themselves, links and support links to their pages on other sites, and how the page was set up.</li>
            <li>While the tools are closed, this website shows none of it to visitors. A level that was published can still be played in the app, where it shows its maker&apos;s display name.</li>
            <li>All of it is erased with its maker&apos;s account.</li>
          </ul>
        </>
      )}
      <h3>Reports</h3>
      <ul>
        <li>A report holds who or what was reported, the reason given, when, the account that sent it and, for a report about a player, the name that player was showing at the time.</li>
        <li>Only moderators see reports, including who sent them. The person reported is not told who it was.</li>
      </ul>
      {made && (
        <>
          <h3>Support links</h3>
          <ul>
            <li>If you are a creator and add support links: which sites you picked and the name you typed for each. They are public. Your page on this website shows a Support button for each, which opens your own page on that site.</li>
            <li>We store nothing about what anyone gives you there, because we never see it. Card and bank details never reach us.</li>
          </ul>
        </>
      )}
      <h3>Totals that name nobody</h3>
      <ul>
        <li>For each day, our server keeps a few totals, so that we can see how much the app is used and whether the server keeps up: how many profiles were made, saved as accounts and deleted; how many profiles were active; how many rooms were opened; for each game, how many matches were started and played to the end, by how many people and for how long; the most people playing at one moment; and how hard the server had to work.</li>
        <li>A total is one number for one day. It does not say who was counted, so it cannot be traced back to you, and nobody but our admins sees it.</li>
        <li>The totals are counted by our own server and kept with the rest of its data. No analytics company is involved, and the app holds no analytics tool.</li>
      </ul>
      <h3>Keeping you signed in and the server safe</h3>
      <ul>
        <li>A random sign-in key for each device you sign in on, kept on our server and on that device. It is removed when you sign out, and when the account is suspended or deleted. Changing your password removes the keys of every other device and keeps the one on the device you changed it on.</li>
        <li>For each link we email you: a scrambled copy that cannot be turned back into the link, the account and address it is for, and when it runs out. The link itself is only in the email.</li>
        <li>Like any online service, our server sees the internet address (IP address) your device connects from. Our software holds it in memory for about an hour at most, to slow down floods of repeated attempts such as password guessing or asking for emails. It does not save it. For the same reason it holds, for up to an hour, a count of the emails sent to an address.</li>
        <li>When something goes wrong, the server writes a short technical note about the fault to its log.</li>
      </ul>

      <h2>What we never store</h2>
      <ul>
        <li><b>Your voice.</b> While your talk button is on, your phone sends what you say to our server, which passes it straight on to the other people in your room who have voices switched on. It is not recorded, saved or listened to. When several people talk at once, a phone plays one voice at a time: the others wait in that phone&apos;s memory, for about half a minute at most, and each is erased as it is played. That is also why a report about voice chat depends on you describing what you heard.</li>
        <li><b>The microphone when you are not talking.</b> It is on only while your talk button is on, and never while the app is in the background.</li>
        <li><b>Who you are outside the game.</b> The app does not ask for your real name, phone number, date of birth, contacts, photos or location, and it uses no advertising ID. About your age it asks one thing: to confirm, when you agree to the terms, that you are {MIN_AGE} or older.</li>
        {ai && <li><b>What you type into the AI generators.</b> It is passed on, as described below, and not kept by us.</li>}
        <li><b>Cookies.</b> This website sets none.</li>
      </ul>

      <h2>What stays on your device</h2>
      <ul>
        <li><b>In the app:</b> your sign-in key, in the phone&apos;s secure storage; your settings for the look, sound, voice chat, vibration, controls and rotation; and a list of up to twelve players you were last in a room with, so that you can still add, block or report them afterwards. The app erases that list when you delete your account in it.</li>
        <li><b>On this website:</b> your sign-in key, in the browser&apos;s storage for this site. Signing out removes it.</li>
        <li><b>On the play screen:</b> a random number, kept while the screen is open, so that a dropped connection can get its seat back.</li>
      </ul>

      <h2>Who else receives data</h2>
      <ul>
        <li><b>{made ? 'Other players and visitors.' : 'Other players.'}</b> Other players can see your username, display name, picture and colour: in rooms, in search, {kept ? 'beside a level you published, ' : ''}and on leaderboards next to your scores.{made ? ' Your page on this website is public. It also shows your text about yourself, your links and support links, when you joined, your published levels and the sprites you shared.' : ''} Your friends can see whether you are online and which room you are in. Someone whose friend request is still waiting cannot: until it is accepted, the request shows each of you only the other&apos;s username, display name, picture and colour.</li>
        {made && <li><b>The sites behind Support buttons.</b> A Support button on a creator&apos;s page leads to another company&apos;s site: Buy Me a Coffee, Ko-fi, PayPal, Patreon or GitHub. We send that site nothing about you, not even which page you came from. What you do there is under that site&apos;s own privacy policy.</li>}
        {ai && <li><b>An AI service</b>, for the generators only. When a creator asks for a level or a sprite from a description, the description they typed is sent to Claude, an AI service run by Anthropic, together with the rules of the game or the size of the sprite. Nothing about the account is sent, and Anthropic handles the description under its own terms. Where the AI service is not set up, a built-in generator answers instead and nothing leaves our server.</li>}
        <li><b>Our moderators&apos; chat.</b> When a report comes in, one line about it may be posted to a private Slack or Discord chat that our moderators use: {made || kept ? "the level's name or the player's username" : "the player's username"}, the reason given, and a link to the reports page. It never says who sent the report.{made ? " The same chat is told when a new creator's first level starts waiting for approval: the level's name, its game and its creator's username." : ''}</li>
        <li><b>Our hosting company.</b> The server and its database run on computers we rent. The company that runs them stores the data for us and can see the internet addresses that connect.</li>
        <li><b>Resend</b>, for emails only. Our server cannot deliver email by itself, so each email is handed to Resend, a company that sends email for websites and apps. Resend receives the address the email goes to and the email itself, which holds your username and, in most cases, a link. It keeps a record of the emails it has sent for a limited time, under its own privacy policy. Nothing else about you is sent to it, and nothing at all if your account has no email address. Where email is not set up on our server, no address can be added and nothing is sent.</li>
      </ul>
      <p>We do not sell data about you, and we do not give it to advertisers. We may have to hand data over where the law requires it.</p>

      <h2>How long we keep it</h2>
      <ul>
        <li><b>Your profile and everything attached to it:</b> until you delete your account. We do not remove profiles for being unused, and that includes guest profiles. We do delete a profile that we learn belongs to someone under {MIN_AGE}.</li>
        <li><b>Your email address:</b> until you change it, remove it or delete the account. An address you never confirm stays on your profile, unused, until then.</li>
        <li><b>Links we emailed you:</b> a link to choose a new password works once, for one hour, and its record is erased when it is used. A link to confirm an address works for 24 hours. The record of any link is erased after it has run out, and at once when you change or remove the address.</li>
        <li><b>Sign-in keys:</b> until you sign out, or the account is suspended or deleted. Changing your password ends the sign-ins on every other device, and choosing a new one with an emailed link ends them all.</li>
        <li><b>Game invites:</b> they stop showing after 30 minutes, or sooner if the room closes. The record itself goes when it is dismissed, when a newer invite from the same friend replaces it, or when either account is deleted.</li>
        <li><b>Reports:</b> kept after they are closed, as a record for the moderators. A report is erased when the account {made || kept ? 'or the level ' : ''}it is about is deleted.</li>
        {(made || kept) && <li><b>A level that a moderator removed:</b> hidden, not erased. It is erased together with its creator&apos;s account.</li>}
        {ai && <li><b>The entries about AI generations:</b> your account is taken off each one after about a day, or at once when you delete your account. What is left, the time, level or sprite, and the cost, is kept as our record of what the AI service cost and says nothing about who asked.</li>}
        <li><b>Rooms and voice:</b> nothing is kept but what a room adds to the day&apos;s totals. A room lives only in the server&apos;s memory and is gone shortly after the last player leaves.</li>
        <li><b>The daily totals:</b> kept. They hold nothing about you, so deleting your account does not change them.</li>
        <li><b>Backups:</b> a backup copy of the database made before you deleted something still contains it, until that backup is replaced by a newer one.</li>
      </ul>

      <h2>Deleting your account</h2>
      <p>
        In the app, tap your picture at the top right, then Delete my account. On this website, use the <Link to="/delete-account">delete account page</Link>.
        You are asked for your password. A guest profile has none: delete it in the app, where the button reads Delete this profile, or write to
        us as described below.
      </p>
      <p>
        It takes effect at once. Gone are your profile and everything attached to it:{' '}
        {made || kept
          ? 'your name and picture, your page, your friends, scores, invites, blocks, stars and likes, every level and sprite you made, including published ones, and any reports about you.'
          : 'your name, your friends, scores, invites, blocks and stars, and any reports about you.'}
      </p>
      <p>
        {ai ? 'Two things stay.' : 'One thing stays.'} Reports you sent are kept without your name on them.
        {ai && ' Entries about AI generations from the last day stay without your account on them.'}
        {(made || kept) && ' Money given to you through a support link was never with us, so deleting your account here changes nothing on that site.'}
        {' '}The daily totals stay as they are: they never said who was counted.
      </p>
      <p>
        If you cannot sign in, for example because you lost your password and the account has no confirmed email address to{' '}
        <Link to="/forgot-password">reset it</Link> with, or because the account is suspended, or you want a guest profile deleted without
        opening the app, write to <SupportEmail /> and tell us the name that starts with @ on your profile. We will delete it for you, and may
        ask a question first to be sure that it is yours.
      </p>

      <h2>Guests</h2>
      <p>
        The app gives you a guest profile the first time it opens, so that you can play without making an account. It has a made-up name such as
        &quot;Player 1234&quot;, no password and no email address, and it is stored on our server like any other profile, so everything above
        applies to it. Save my account turns it into an account with a username and password, and keeps its friends and scores.
      </p>
      <p>
        Before anything else, the app asks you to agree to the <Link to="/terms">terms</Link>, and with that to confirm that you are{' '}
        {MIN_AGE} or older. Until you have, the app shows nothing but that question, and our server keeps the profile&apos;s made-up name and
        does not pass its voice on.
      </p>
      <p>
        A guest profile can only be reached from the phone it was made on. If you sign in to a different account on that phone, or the app&apos;s
        data is lost, the guest profile stays on our server but can no longer be opened. To avoid leaving one behind, delete it first: tap your
        picture at the top right, then Delete this profile. If one is left behind and you still know its name, write to us and we will delete
        it, as described above.
      </p>
      <p>
        Someone who joins a room without any profile gives only the name they type. It is held in memory while they are in the room and nothing
        about them is saved. They can listen but not talk, and their scores are not kept.
      </p>

      <h2>Under {MIN_AGE}</h2>
      <p>
        {APP_NAME} is for people aged {MIN_AGE} and over, and the <Link to="/terms">terms</Link> require it. It is not meant for children, and
        we do not knowingly keep data about anyone under {MIN_AGE}.
      </p>
      <p>
        We cannot check anyone&apos;s age. The app asks for no date of birth and no proof of age: agreeing to the terms is the confirmation.
        The guest profile is made as the app first opens, just before it asks, so one can exist for someone who never answered.
      </p>
      <p>
        If we learn that a profile belongs to someone under {MIN_AGE}, we delete it, with everything attached to it. If you are a parent or
        guardian and believe your child has a profile, you can delete it on their phone, as described under Deleting your account, or write to{' '}
        <SupportEmail /> with the name that starts with @ on the profile.
      </p>

      <h2>Your choices</h2>
      <ul>
        {made
          ? <li>See and change your profile in the app, behind your picture at the top right, and on this website under Studio.</li>
          : <li>See and change your profile in the app, behind your picture at the top right. On this website, <Link to="/account">your account page</Link> shows it once you have signed in.</li>}
        <li>Change your password in the same two places. Every other device signed in to the account is then signed out.</li>
        <li>Add, change or remove your email address in the same two places. You are asked for your password, and a new address has to be confirmed before it is used.</li>
        <li>Switch voice chat off in the app&apos;s settings, or refuse the microphone. You can then still listen.</li>
        <li>Block a player, so that you no longer hear or find each other. The <Link to="/terms">terms</Link> say how.</li>
        <li>Delete your account, as described above.</li>
        <li>Ask us what we hold about you, or ask us to correct it, at <SupportEmail />. Depending on where you live, the law may give you further rights over your data. Write to the same address to use them.</li>
      </ul>

      <h2>Changes</h2>
      <p>When this policy changes, the new text is put on this page and the date at the top changes with it.</p>

      <h2>Contact</h2>
      <p>
        <OperatorName />, <LegalRegion />. Write to <SupportEmail />, or see the <Link to="/contact">contact page</Link>.
      </p>
    </LegalPage>
  );
}
