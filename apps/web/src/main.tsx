import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider, RequireUser } from './auth.tsx';
import { Layout } from './ui/Layout.tsx';
import { Admin } from './pages/Admin.tsx';
import { ConfirmEmail } from './pages/ConfirmEmail.tsx';
import { Contact } from './pages/Contact.tsx';
import { Creator } from './pages/Creator.tsx';
import { DeleteAccount } from './pages/DeleteAccount.tsx';
import { ForgotPassword } from './pages/ForgotPassword.tsx';
import { Join } from './pages/Join.tsx';
import { Landing } from './pages/Landing.tsx';
import { LevelEditor } from './pages/LevelEditor.tsx';
import { Levels } from './pages/Levels.tsx';
import { Login } from './pages/Login.tsx';
import { Privacy } from './pages/Privacy.tsx';
import { ProfileSettings } from './pages/ProfileSettings.tsx';
import { ResetPassword } from './pages/ResetPassword.tsx';
import { Sprites } from './pages/Sprites.tsx';
import { Studio } from './pages/Studio.tsx';
import { Terms } from './pages/Terms.tsx';
import { TipReturn } from './pages/TipReturn.tsx';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/levels" element={<Levels />} />
            <Route path="/c/:username" element={<Creator />} />
            <Route path="/delete-account" element={<DeleteAccount />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/confirm-email" element={<ConfirmEmail />} />
            <Route path="/join/:code" element={<Join />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/tip/return" element={<TipReturn />} />
            <Route path="/studio" element={<RequireUser><Studio /></RequireUser>} />
            <Route path="/studio/sprites" element={<RequireUser><Sprites /></RequireUser>} />
            <Route path="/studio/profile" element={<RequireUser><ProfileSettings /></RequireUser>} />
            <Route path="/studio/level/:id" element={<RequireUser><LevelEditor /></RequireUser>} />
            <Route path="/admin" element={<RequireUser admin><Admin /></RequireUser>} />
            <Route path="*" element={<p className="center-note">That page does not exist.</p>} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
