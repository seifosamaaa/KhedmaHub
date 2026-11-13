// app.routes.ts
import { Routes } from '@angular/router';
import {adminOnlyGuard, authChildGuard, guestGuard } from './core/auth/auth.guard';

export const routes: Routes = [
  {
    path: 'login',
    canMatch: [guestGuard],
    loadComponent: () =>
      import('./features/login/login-page.component').then(
        (m) => m.LoginPageComponent
      ),
  },

  {
    path: 'forgot-password',
    canMatch: [guestGuard],
    loadComponent: () =>
      import('./features/login/forgot-password-page.component').then(
        (m) => m.ForgotPasswordPageComponent
      ),
  },

  {
    path: '',
    canActivateChild: [authChildGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },

      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/dashboard/dashboard-page.component').then(
            (m) => m.DashboardPageComponent
          ),
      },

      {
        path: 'providers',
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'craftsmen' },
          {
            path: 'craftsmen',
            loadComponent: () =>
              import(
                './features/providers/craftsmen-categories/craftsmen-categories.component'
              ).then((m) => m.CraftsmenCategoriesComponent),
          },
          {
            path: 'craftsmen-list',
            loadComponent: () =>
              import('./features/providers/craftsmen-list/craftsmen-list.component').then(
                (m) => m.CraftsmenListComponent
              ),
          },
        ],
      },

      {
        path: 'clients',
        loadComponent: () =>
          import('./features/clients/clients-page.component').then(
            (m) => m.ClientsPageComponent
          ),
      },

      {
        path: 'services',
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'catalog' },
          {
            path: 'catalog',
            loadComponent: () =>
              import('./features/services/catalog/services-catalog.component').then(
                (m) => m.ServicesCatalogComponent
              ),
          },
          {
            path: 'service-list',
            loadComponent: () =>
              import('./features/services/service-list/service-list.component').then(
                (m) => m.ServiceListComponent
              ),
          },
        ],
      },

      {
        path: 'orders',
        loadComponent: () =>
          import('./features/orders/orders-page.component').then(
            (m) => m.OrdersPageComponent
          ),
      },

      {
        path: 'users',
        canMatch: [adminOnlyGuard],
        loadComponent: () =>
          import('./features/admin-users/admin-users').then((m) => m.AdminUsers),
      },
    ],
  },

  { path: '**', redirectTo: '' },
];
