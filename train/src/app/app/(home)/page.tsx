import { redirect } from 'next/navigation';

/**
 * There used to be an overview here beside Today, showing the same session
 * twice. Today is the one home screen; the figures live under Progress.
 */
export default function AppHome() {
  redirect('/app/today');
}
