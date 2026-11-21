import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';

import { CraftsmenListComponent } from './craftsmen-list.component';
import { ProvidersService } from '../../../service/providers/providers-service';

describe('CraftsmenListComponent create/edit/delete + rating precedence', () => {
  let fixture: ComponentFixture<CraftsmenListComponent>;
  let component: CraftsmenListComponent;
  let updateCalls: Array<{ id: number; patch: any }> = [];
  let createCalls: any[] = [];
  let deleteCalls: number[] = [];

  const craftCategory = {
    id: 10,
    name: 'Electricians',
    slug: 'electricians',
    basePrice: 100,
  };

  const reviewedProvider = {
    id: 1,
    name: 'Reviewed Provider',
    phone: '07970000001',
    status: 'active',
    craftCategoryId: 10,
    ratingAvg: 4.3,
    ratingCount: 9,
    createdAt: '2026-11-20T10:00:00.000Z',
  } as any;

  const unratedProvider = {
    id: 2,
    name: 'Unrated Provider',
    phone: '07970000002',
    status: 'pending',
    craftCategoryId: 10,
    ratingAvg: 0,
    ratingCount: 0,
    createdAt: '2026-11-20T11:00:00.000Z',
  } as any;

  const overriddenProvider = {
    ...reviewedProvider,
    id: 4,
    name: 'Override Provider',
    adminRatingOverride: 4.5,
  } as any;

  const overrideOnlyProvider = {
    ...unratedProvider,
    id: 5,
    name: 'Admin-rated Provider',
    adminRatingOverride: 4.5,
  } as any;

  const updatedProvider = {
    ...unratedProvider,
    name: 'Edited Provider',
    phone: '07970000009',
    status: 'rejected',
    adminRatingOverride: 4.5,
    area: 'Giza',
    address: '3 Edit Street',
    lat: 30.2,
    lng: 31.3,
    workFrom: '09:00',
    workTo: '17:00',
  } as any;

  beforeEach(async () => {
    updateCalls = [];
    createCalls = [];
    deleteCalls = [];

    const queryParamMap = {
      get: () => null,
      has: () => false,
    };

    await TestBed.configureTestingModule({
      imports: [CraftsmenListComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        {
          provide: ProvidersService,
          useValue: {
            listProviders: async () => ({
              items: [reviewedProvider, unratedProvider, overriddenProvider, overrideOnlyProvider],
            }),
            listCraftCategories: async () => ({ items: [craftCategory] }),
            updateProvider: async (id: number, patch: any) => {
              updateCalls.push({ id, patch });
              return { item: updatedProvider };
            },
            createProvider: async (dto: any) => {
              createCalls.push(dto);
              return { item: { ...dto, id: 99, status: 'pending' } };
            },
            deleteProvider: async (id: number) => {
              deleteCalls.push(id);
              return { ok: true };
            },
          },
        },
        {
          provide: (await import('@angular/router')).ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap },
            queryParamMap: of(queryParamMap),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CraftsmenListComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('keeps the genuine aggregate authoritative and shows the admin override separately', () => {
    const rating = component.ratingOf(overriddenProvider);

    expect(rating.isDemo).toBe(false);
    expect(rating.source).toBe('review');
    expect(rating.ratingAvg).toBe(4.3);
    expect(rating.ratingCount).toBe(9);
    expect(component.ratingText(overriddenProvider)).toBe('4.3 (9)');
    expect(component.ratingSourceKey(overriddenProvider)).toBe('providersPages.ratingSourceReviews');
    expect(component.separateAdminRatingText(overriddenProvider)).toBe('4.5');
  });

  it('uses the admin override only as fallback when no genuine reviews exist', () => {
    const fallback = component.ratingOf(overrideOnlyProvider);

    expect(fallback.source).toBe('admin');
    expect(fallback.ratingAvg).toBe(4.5);
    expect(component.ratingText(overrideOnlyProvider)).toBe('4.5');
    expect(component.ratingSourceKey(overrideOnlyProvider)).toBe('providersPages.ratingSourceAdmin');
    expect(component.separateAdminRatingText(overrideOnlyProvider)).toBeNull();
  });

  it('uses the genuine aggregate when no override exists', () => {
    const rating = component.ratingOf(reviewedProvider);

    expect(rating.isDemo).toBe(false);
    expect(rating.source).toBe('review');
    expect(rating.ratingAvg).toBe(4.3);
    expect(rating.ratingCount).toBe(9);
    expect(component.ratingText(reviewedProvider)).toBe('4.3 (9)');
    expect(component.separateAdminRatingText(reviewedProvider)).toBeNull();
  });

  it('never fabricates a demo rating', () => {
    const unrated = component.ratingOf(unratedProvider);

    expect(unrated.source).toBe('none');
    expect(unrated.ratingAvg).toBe(0);
    expect(unrated.isDemo).toBe(false);
    expect(component.ratingText(unratedProvider)).toBeTruthy();
    expect(component.ratingOf(unratedProvider)).toEqual(unrated);
  });

  it('prefills the full edit modal with status and rating override', async () => {
    await component.openEdit(overriddenProvider);

    expect(component.editOpen()).toBe(true);
    expect(component.editId()).toBe(4);
    expect(component.editName()).toBe(overriddenProvider.name);
    expect(component.editCraftCategoryId()).toBe('10');
    expect(component.editStatus()).toBe('active');
    expect(component.editAdminRatingOverride()).toBe('4.5');
  });

  it('renders the saved craft and status as selected in the edit modal', async () => {
    await component.openEdit(overriddenProvider);
    await fixture.whenStable();
    fixture.detectChanges();

    const selects = Array.from(
      fixture.nativeElement.querySelectorAll('.kh-modal select')
    ) as HTMLSelectElement[];
    expect(selects.length).toBeGreaterThanOrEqual(2);
    expect(selects[0].value).toBe('10');
    expect(selects[1].value).toBe('active');
  });

  it('rejects invalid work hours without calling the API', async () => {
    await component.openEdit(unratedProvider);
    component.editWorkFrom.set('25:00');
    component.editWorkTo.set('17:00');

    await component.saveEdit();

    expect(component.editError()).toBeTruthy();
    expect(updateCalls.length).toBe(0);
    expect(component.editOpen()).toBe(true);
  });

  it('rejects an invalid rating override without calling the API', async () => {
    await component.openEdit(unratedProvider);
    component.editAdminRatingOverride.set('7');

    await component.saveEdit();

    expect(component.editError()).toBeTruthy();
    expect(updateCalls.length).toBe(0);
  });

  it('rejects a rating override that is not a half-star increment', async () => {
    await component.openEdit(unratedProvider);
    component.editAdminRatingOverride.set('4.55');

    await component.saveEdit();

    expect(component.editError()).toBeTruthy();
    expect(updateCalls.length).toBe(0);
  });

  it('sends the explicit full-edit allowlist and updates the row in place', async () => {
    const untouched = { ...reviewedProvider, id: 3 } as any;
    component.items.set([untouched, unratedProvider]);

    await component.openEdit(unratedProvider);
    component.editName.set('Edited Provider');
    component.editPhone.set('07970000009');
    component.editStatus.set('rejected');
    component.editAdminRatingOverride.set('4.5');
    component.editArea.set('Giza');
    component.editAddress.set('3 Edit Street');
    component.editLat.set('30.2');
    component.editLng.set('31.3');
    component.editWorkFrom.set('09:00');
    component.editWorkTo.set('17:00');

    await component.saveEdit();

    expect(updateCalls.length).toBe(1);
    expect(updateCalls[0].id).toBe(2);
    expect(updateCalls[0].patch).toEqual({
      status: 'rejected',
      adminRatingOverride: 4.5,
      name: 'Edited Provider',
      phone: '07970000009',
      craftCategoryId: 10,
      area: 'Giza',
      address: '3 Edit Street',
      lat: 30.2,
      lng: 31.3,
      workFrom: '09:00',
      workTo: '17:00',
    });
    for (const forbidden of [
      'isBlocked',
      'ratingAvg',
      'ratingCount',
      'password',
      'passwordHash',
      'id',
      'createdAt',
    ]) {
      expect(Object.keys(updateCalls[0].patch)).not.toContain(forbidden);
    }

    expect(component.items().map((p) => p.id)).toEqual([3, 2]);
    expect(component.items()[1].name).toBe('Edited Provider');
    expect(component.editOpen()).toBe(false);
    expect(component.notice()).toBeTruthy();
  });

  it('creates a provider with an explicit payload and clears the password', async () => {
    await component.openCreate();
    component.createName.set(' New Provider ');
    component.createPhone.set('07970000077');
    component.createPassword.set('Str0ng!Pass');
    component.createCraftCategoryId.set('10');
    component.createArea.set('Cairo');
    component.createLat.set('30.1');
    component.createLng.set('31.2');

    await component.saveCreate();

    expect(createCalls.length).toBe(1);
    expect(createCalls[0]).toEqual({
      name: 'New Provider',
      phone: '07970000077',
      password: 'Str0ng!Pass',
      craftCategoryId: 10,
      area: 'Cairo',
      address: null,
      lat: 30.1,
      lng: 31.2,
      workFrom: null,
      workTo: null,
    });
    expect(component.createOpen()).toBe(false);
    expect(component.createPassword()).toBe('');
    expect(component.notice()).toBeTruthy();
  });

  it('requires the typed provider name before deleting', async () => {
    await component.openDelete(unratedProvider);

    expect(component.deleteValidity().ok).toBe(false);
    await component.confirmDelete();
    expect(deleteCalls.length).toBe(0);

    component.onDeleteConfirmName('Wrong Name');
    expect(component.deleteValidity().ok).toBe(false);

    component.onDeleteConfirmName(unratedProvider.name);
    expect(component.deleteValidity().ok).toBe(true);
    await component.confirmDelete();

    expect(deleteCalls).toEqual([2]);
    expect(component.deleteOpen()).toBe(false);
    expect(component.notice()).toBeTruthy();
  });
});
