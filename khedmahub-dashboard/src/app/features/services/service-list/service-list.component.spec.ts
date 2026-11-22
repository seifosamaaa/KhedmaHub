import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter, ActivatedRoute } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';

import { ServiceListComponent } from './service-list.component';
import { ServicesService } from '../../../service/services/services.service';

describe('ServiceListComponent create/edit/delete', () => {
  let fixture: ComponentFixture<ServiceListComponent>;
  let component: ServiceListComponent;
  let createCalls: any[] = [];
  let updateCalls: Array<{ id: number; patch: any }> = [];
  let deleteCalls: number[] = [];
  let listedServices: any[] = [];
  let listCallCount = 0;

  const category = {
    id: 5,
    name: 'Restaurants',
    slug: 'restaurants',
  };

  const service = {
    id: 1,
    categoryId: 5,
    name: 'Cafe One',
    phone: '07950000001',
    area: 'Maadi',
    address: '1 Main Street',
    openFrom: '08:00',
    openTo: '16:00',
    menuUrl: 'https://example.com/menu',
    lat: 30.1,
    lng: 31.2,
    ratingAvg: 4.1,
    ratingCount: 7,
    createdAt: '2026-11-20T10:00:00.000Z',
  } as any;

  beforeEach(async () => {
    createCalls = [];
    updateCalls = [];
    deleteCalls = [];
    listedServices = [{ ...service }];
    listCallCount = 0;

    const queryParamMap = {
      get: () => null,
      has: () => false,
    };

    await TestBed.configureTestingModule({
      imports: [ServiceListComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        {
          provide: ServicesService,
          useValue: {
            listServiceCategories: async () => ({ items: [category] }),
            listPublicServices: async () => {
              listCallCount += 1;
              return { items: listedServices.map((row) => ({ ...row })) };
            },
            createPublicService: async (dto: any) => {
              createCalls.push(dto);
              const item = { ...dto, id: 99, ratingAvg: 0, ratingCount: 0 };
              listedServices = [item, ...listedServices];
              return { item };
            },
            updatePublicService: async (id: number, patch: any) => {
              updateCalls.push({ id, patch });
              const item = { ...listedServices.find((row) => row.id === id), ...patch, id };
              listedServices = listedServices.map((row) => (row.id === id ? item : row));
              return { item };
            },
            deletePublicService: async (id: number) => {
              deleteCalls.push(id);
              listedServices = listedServices.filter((row) => row.id !== id);
              return { message: 'Deleted' };
            },
          },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap },
            queryParamMap: of(queryParamMap),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ServiceListComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('creates a service with an explicit backend-compatible payload', async () => {
    await component.openCreate();
    component.createName.set(' New Cafe ');
    component.createCategoryId.set('5');
    component.createPhone.set('07950000099');
    component.createArea.set('Nasr City');
    component.createAddress.set('2 Edit Street');
    component.createOpenFrom.set('09:00');
    component.createOpenTo.set('17:00');
    component.createMenuUrl.set('https://example.com/new');
    component.createLat.set('30.2');
    component.createLng.set('31.3');

    await component.saveCreate();

    expect(createCalls.length).toBe(1);
    expect(createCalls[0]).toEqual({
      name: 'New Cafe',
      categoryId: 5,
      phone: '07950000099',
      area: 'Nasr City',
      address: '2 Edit Street',
      openFrom: '09:00',
      openTo: '17:00',
      menuUrl: 'https://example.com/new',
      lat: 30.2,
      lng: 31.3,
    });
    for (const forbidden of ['id', 'ratingAvg', 'ratingCount', 'createdAt']) {
      expect(Object.keys(createCalls[0])).not.toContain(forbidden);
    }
    expect(component.createOpen()).toBe(false);
    expect(component.notice()).toBeTruthy();
  });

  it('rejects invalid create input without calling the API', async () => {
    await component.openCreate();
    component.createName.set('Bad Hours');
    component.createCategoryId.set('5');
    component.createOpenFrom.set('25:00');
    component.createOpenTo.set('17:00');

    await component.saveCreate();

    expect(component.createError()).toBeTruthy();
    expect(createCalls.length).toBe(0);
    expect(component.createOpen()).toBe(true);
  });

  it('sends an explicit edit allowlist and preserves ratings', async () => {
    component.openEdit(service);
    component.editName.set('Cafe Edited');
    component.editArea.set('Giza');

    await component.saveEdit();

    expect(updateCalls.length).toBe(1);
    expect(updateCalls[0].id).toBe(1);
    expect(updateCalls[0].patch).toEqual({
      name: 'Cafe Edited',
      categoryId: 5,
      phone: '07950000001',
      area: 'Giza',
      address: '1 Main Street',
      openFrom: '08:00',
      openTo: '16:00',
      menuUrl: 'https://example.com/menu',
      lat: 30.1,
      lng: 31.2,
    });
    for (const forbidden of ['id', 'ratingAvg', 'ratingCount', 'createdAt', 'updatedAt']) {
      expect(Object.keys(updateCalls[0].patch)).not.toContain(forbidden);
    }
    expect(component.editOpen()).toBe(false);
    expect(component.notice()).toBeTruthy();
  });

  it('renders the stored category in the edit select (options load before the modal)', async () => {
    await component.openEdit(service);
    fixture.detectChanges();

    const selects = fixture.nativeElement.querySelectorAll('.kh-modal-panel select');
    expect(selects.length).toBe(1);
    expect(selects[0].value).toBe('5');
  });

  it('re-reads the edited service after save so the table is never stale', async () => {
    const callsBeforeEdit = listCallCount;
    component.openEdit(service);
    component.editName.set('Cafe Edited');

    await component.saveEdit();

    expect(updateCalls.length).toBe(1);
    expect(listCallCount).toBeGreaterThan(callsBeforeEdit);
    expect(component.items().find((row) => Number(row.id) === 1)?.name).toBe('Cafe Edited');
  });

  it('requires the typed service name before deleting', async () => {
    component.openDelete(service);

    expect(component.deleteValidity().ok).toBe(false);
    await component.confirmDelete();
    expect(deleteCalls.length).toBe(0);

    component.onDeleteConfirmName('Wrong Name');
    expect(component.deleteValidity().ok).toBe(false);

    component.onDeleteConfirmName(service.name);
    expect(component.deleteValidity().ok).toBe(true);
    await component.confirmDelete();

    expect(deleteCalls).toEqual([1]);
    expect(component.deleteOpen()).toBe(false);
    expect(component.notice()).toBeTruthy();
  });
});
