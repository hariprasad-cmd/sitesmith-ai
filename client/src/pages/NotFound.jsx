import { Link } from 'react-router';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md px-4 py-24 text-center">
      <p className="text-6xl font-extrabold text-red-400">404</p>
      <h1 className="mt-4 text-2xl font-bold">Page not found</h1>
      <p className="mt-2 text-zinc-400">The page you're looking for doesn't exist.</p>
      <Link to="/" className="mt-6 inline-block rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold hover:bg-red-500">
        Go home
      </Link>
    </div>
  );
}
