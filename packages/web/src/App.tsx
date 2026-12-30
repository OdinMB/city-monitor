import { useEffect } from 'react';
import { Routes, Route, useParams, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HelmetProvider } from 'react-helmet-async';
import { useTranslation } from 'react-i18next';
import { CityProvider } from './hooks/CityProvider.js';
import { useCityConfig } from './hooks/useCityConfig.js';
import { useTheme } from './hooks/useTheme.js';
import { useBootstrap } from './hooks/useBootstrap.js';
import { useSetupSession } from './hooks/useSetupSession.js';
import { Shell } from './components/layout/Shell.js';
import { CommandLayout } from './components/layout/CommandLayout.js';
import { getAllCities, getCityConfig, getDefaultCityId } from './config/index.js';
import { siteIdentity } from './site-identity.js';
import { CityPickerPage } from './pages/CityPickerPage.js';
import { ImprintPage } from './pages/ImprintPage.js';
import { PrivacyPage } from './pages/PrivacyPage.js';
import { NoTrackingPage } from './pages/NoTrackingPage.js';
import { SourcesPage } from './pages/SourcesPage.js';
import { AdminPage } from './pages/AdminPage.js';
import { ErrorBoundary } from 'react-error-boundary';
import { AppErrorFallback } from './components/ErrorFallback.js';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 2 * 60 * 1000,
      gcTime: 30 * 60 * 1000,
      refetchOnWindowFocus: true,
      retry: 2,
    },
  },
});

function Dashboard() {
  const city = useCityConfig();
  useBootstrap(city.id);
  // The setup and map state from a shared link or the setup cookie, before
  // the map's first paint, so the city's layers draw at once.
  useSetupSession(city.id, city.features);

  useEffect(() => {
    document.title = `${siteIdentity.name} — ${city.name}`;
  }, [city.name]);

  return (
    <Shell>
      <CommandLayout />
    </Shell>
  );
}

/**
 * `/`: the city picker while several cities are active, else straight to the
 * one city's dashboard, so a fork with one city sees no picker.
 */
function Home() {
  const cities = getAllCities();
  if (cities.length < 2) return <Navigate to={`/${getDefaultCityId(cities)}`} replace />;
  return <CityPickerPage cities={cities} />;
}

function CityRoute() {
  const { cityId } = useParams<{ cityId: string }>();
  const config = cityId ? getCityConfig(cityId) : undefined;
  const configId = config?.id;

  // The city's colours (globals.css, [data-city]) on every page of the city:
  // its dashboard and its Sources page.
  useEffect(() => {
    if (!configId) return;
    document.documentElement.setAttribute('data-city', configId);
    return () => document.documentElement.removeAttribute('data-city');
  }, [configId]);

  if (!config) {
    return <Navigate to="/" replace />;
  }

  // Keyed by city: a switch mounts the city's page afresh. The map is made once
  // per mount with its city's bounds, and the data hooks would show the last
  // city's data as a placeholder until the new city's arrived.
  return (
    <CityProvider key={cityId} cityId={cityId}>
      <Routes>
        <Route index element={<Dashboard />} />
        <Route path="sources" element={<SourcesPage />} />
        <Route path="*" element={<Navigate to={`/${cityId}`} replace />} />
      </Routes>
    </CityProvider>
  );
}

export function App() {
  const theme = useTheme((s) => s.theme);
  const { i18n } = useTranslation();

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = i18n.language;
    document.documentElement.dir = i18n.language === 'ar' ? 'rtl' : 'ltr';
  }, [i18n.language]);

  return (
    <HelmetProvider>
      <QueryClientProvider client={queryClient}>
        <ErrorBoundary FallbackComponent={AppErrorFallback}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/imprint" element={<ImprintPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/no-ads-no-tracking" element={<NoTrackingPage />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="/:cityId/*" element={<CityRoute />} />
          </Routes>
        </ErrorBoundary>
      </QueryClientProvider>
    </HelmetProvider>
  );
}
