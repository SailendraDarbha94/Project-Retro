import { Link } from 'react-router-dom';
import { LegalPage, LegalRegion, OperatorName, SupportEmail } from '../ui/legal.tsx';

/** Open to everyone: app stores ask for published contact details that players can reach easily. */
export function Contact() {
  return (
    <LegalPage title="CONTACT">
      <p>
        Project Retro is run by <OperatorName />, <LegalRegion />.
      </p>

      <h2>Write to us</h2>
      <p className="lead"><SupportEmail /></p>
      <p>Use this address for help with your account, for questions about your data, or if you think a moderator&apos;s decision was wrong.</p>
      <p>
        Forgot your password? If your account has a confirmed email address, you can <Link to="/forgot-password">reset it yourself</Link>.
      </p>

      <h2>Reporting a player or a level</h2>
      <p>
        The Report button in the app is the best way. Tap the three dots next to the player or the level, then Report. The report then reaches
        our moderators with the right player or level attached, and you can block the player in the same step. On this website, a
        creator&apos;s page has a Report button once you are signed in.
      </p>
      <p>Voice chat is not recorded, so say in the report what you heard.</p>
      <p>If someone is in danger, contact your local emergency services first.</p>

      <h2>More</h2>
      <ul>
        <li><Link to="/privacy">Privacy policy</Link></li>
        <li><Link to="/terms">Terms</Link></li>
        <li><Link to="/delete-account">Delete your account</Link></li>
      </ul>
    </LegalPage>
  );
}
