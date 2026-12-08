// Public surface of the auth module. Screens and components import useAuth and
// the types from here so the file layout under src/auth stays an implementation
// detail, the way src/theme/index.ts does for the theme module.
export {
  AuthProvider,
  useAuth,
  CURRENT_TERMS_VERSION,
  type AuthStatus,
  type AuthUser,
  type AuthContextValue,
  type SignUpResult,
  type SignInResult,
} from './AuthProvider';
