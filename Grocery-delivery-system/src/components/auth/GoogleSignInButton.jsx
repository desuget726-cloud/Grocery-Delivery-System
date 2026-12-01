import { GoogleLogin } from '@react-oauth/google'

const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim()

function GoogleSignInButton({ onSuccess, onError }) {
  if (!googleClientId) {
    return (
      <p role="status" className="rounded-xl bg-amber-50 px-4 py-3 text-center text-sm text-amber-800">
        Google Sign-In is not configured. Ask the administrator to add VITE_GOOGLE_CLIENT_ID to the frontend .env file.
      </p>
    )
  }

  return (
    <div className="flex w-full justify-center [&>div]:w-full [&>div]:max-w-[400px]">
      <GoogleLogin
        onSuccess={onSuccess}
        onError={() => onError('Google sign-in could not be completed. Please try again.')}
        useOneTap={false}
        width="400"
        size="large"
        text="continue_with"
        shape="rectangular"
      />
    </div>
  )
}

export default GoogleSignInButton
