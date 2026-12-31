import type { ReactNode } from 'react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import {
  createBrowserRouter,
  createMemoryRouter,
  RouterProvider,
} from 'react-router';
import { createQueryClient } from '../shared/api/query-client';
import { Raiz } from './layouts/Raiz';
import { FalhaAoAbrirArea } from './pages/FalhaAoAbrirArea';
import { routes } from './routes/model';
import { PaginaRota } from './routes/PaginaRota';
import './styles.css';

type AppOptions = {
  initialEntry?: string;
  queryClient?: QueryClient;
  testPanel?: ReactNode;
};

export function createApp({
  initialEntry,
  queryClient = createQueryClient(),
  testPanel,
}: AppOptions = {}) {
  const routeObjects = [
    {
      element: <Raiz testPanel={testPanel} />,
      errorElement: <FalhaAoAbrirArea />,
      children: [
        ...routes.map((route) => ({
          id: route.id,
          path: route.path,
          caseSensitive: true,
          element: <PaginaRota route={route} />,
        })),
        { path: '*', element: null },
      ],
    },
  ];
  const router =
    initialEntry === undefined
      ? createBrowserRouter(routeObjects)
      : createMemoryRouter(routeObjects, { initialEntries: [initialEntry] });
  return {
    router,
    queryClient,
    element: (
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    ),
  };
}
