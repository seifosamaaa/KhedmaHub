import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';

import { ClientsService } from './clients/clients-service';
import {
  allowedStatusTransitions,
  OrdersService,
  REQUEST_STATUSES,
} from './orders/orders.service';
import { ProvidersService } from './providers/providers-service';
import { ServicesService } from './services/services.service';

describe('Dashboard edit service methods', () => {
  let clients: ClientsService;
  let orders: OrdersService;
  let providers: ProvidersService;
  let services: ServicesService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });

    clients = TestBed.inject(ClientsService);
    orders = TestBed.inject(OrdersService);
    providers = TestBed.inject(ProvidersService);
    services = TestBed.inject(ServicesService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('updateClient sends an explicit allowlisted PATCH payload', async () => {
    const dto = {
      name: 'Client Name',
      phone: '07980000001',
      area: 'Nasr City',
      address: '1 Edit Street',
      lat: 30.1,
      lng: 31.2,
    };

    const promise = firstValueFrom(clients.updateClient(7, dto));
    const req = http.expectOne((r) => r.url.endsWith('/dashboard/clients/7'));

    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual(dto);
    req.flush({ client: { id: 7, ...dto } });

    const result = await promise;
    expect(result.client.id).toBe(7);
  });

  it('updateProvider sends an explicit allowlisted PATCH payload', async () => {
    const patch = {
      name: 'Provider Name',
      phone: '07970000002',
      craftCategoryId: 3,
      area: 'Giza',
      address: '2 Edit Street',
      lat: 30.2,
      lng: 31.3,
      workFrom: '09:00',
      workTo: '17:00',
    };

    const promise = providers.updateProvider(11, patch);
    const req = http.expectOne((r) => r.url.endsWith('/dashboard/providers/11'));

    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual(patch);
    req.flush({ item: { id: 11, ...patch } });

    const result = await promise;
    expect(result.item.id).toBe(11);
  });

  it('createProvider sends an explicit allowlisted POST payload', async () => {
    const dto = {
      name: 'New Provider',
      phone: '07970000099',
      password: 'Str0ng!Pass',
      craftCategoryId: 3,
      area: 'Cairo',
      address: null,
      lat: null,
      lng: null,
      workFrom: null,
      workTo: null,
    };

    const promise = providers.createProvider(dto);
    const req = http.expectOne((r) => r.url.endsWith('/dashboard/providers'));

    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(dto);
    expect(Object.keys(req.request.body)).not.toContain('isBlocked');
    expect(Object.keys(req.request.body)).not.toContain('status');
    req.flush({ item: { id: 21, ...dto } });

    const result = await promise;
    expect(result.item.id).toBe(21);
  });

  it('deleteProvider sends DELETE to the provider resource', async () => {
    const promise = providers.deleteProvider(21);
    const req = http.expectOne((r) => r.url.endsWith('/dashboard/providers/21'));

    expect(req.request.method).toBe('DELETE');
    expect(req.request.body).toBeNull();
    req.flush({ ok: true });

    const result = await promise;
    expect(result.ok).toBe(true);
  });

  it('createPublicService sends an explicit allowlisted POST payload', async () => {
    const dto = {
      name: 'New Service',
      categoryId: 5,
      phone: '07950000099',
      area: 'Nasr City',
      address: null,
      openFrom: '09:00',
      openTo: '17:00',
      menuUrl: null,
      lat: 30.2,
      lng: 31.3,
    };

    const promise = services.createPublicService(dto);
    const req = http.expectOne((r) => r.url.endsWith('/dashboard/catalog/public-services'));

    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(dto);
    for (const forbidden of ['id', 'ratingAvg', 'ratingCount', 'createdAt']) {
      expect(Object.keys(req.request.body as object)).not.toContain(forbidden);
    }
    req.flush({ item: { id: 31, ...dto } });

    const result = await promise;
    expect(result.item.id).toBe(31);
  });

  it('updatePublicService sends PUT to the public-service resource', async () => {
    const patch = {
      name: 'Edited Service',
      categoryId: 5,
      phone: null,
      area: 'Giza',
      address: null,
      openFrom: null,
      openTo: null,
      menuUrl: null,
      lat: null,
      lng: null,
    };

    const promise = services.updatePublicService(31, patch);
    const req = http.expectOne(
      (r) => r.method === 'PUT' && r.url.endsWith('/dashboard/catalog/public-services/31')
    );

    expect(req.request.body).toEqual(patch);
    for (const forbidden of ['id', 'ratingAvg', 'ratingCount', 'createdAt']) {
      expect(Object.keys(req.request.body as object)).not.toContain(forbidden);
    }
    req.flush({ item: { id: 31, ...patch } });

    const result = await promise;
    expect(result.item.id).toBe(31);
  });

  it('deletePublicService sends DELETE to the public-service resource', async () => {
    const promise = services.deletePublicService(31);
    const req = http.expectOne((r) => r.url.endsWith('/dashboard/catalog/public-services/31'));

    expect(req.request.method).toBe('DELETE');
    expect(req.request.body).toBeNull();
    req.flush({ message: 'Deleted' });

    const result = await promise;
    expect(result.message).toBe('Deleted');
  });

  it('updateNote sends only { note } to the dedicated note route', async () => {
    const promise = orders.updateNote(42, 'edited note');
    const req = http.expectOne((r) => r.url.endsWith('/dashboard/requests/42/note'));

    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ note: 'edited note' });
    req.flush({ item: { id: 42, note: 'edited note' } });

    const result = await promise;
    expect(result.item.note).toBe('edited note');
  });

  it('updateNote allows clearing a note with null', async () => {
    const promise = orders.updateNote(43, null);
    const req = http.expectOne((r) => r.url.endsWith('/dashboard/requests/43/note'));

    expect(req.request.body).toEqual({ note: null });
    req.flush({ item: { id: 43, note: null } });

    const result = await promise;
    expect(result.item.note).toBeNull();
  });

  it('setStatus sends only { status } to the dedicated status route', async () => {
    const promise = orders.setStatus(44, 'rejected');
    const req = http.expectOne((r) => r.url.endsWith('/dashboard/requests/44/status'));

    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ status: 'rejected' });
    expect(Object.keys(req.request.body)).toEqual(['status']);
    req.flush({ item: { id: 44, status: 'rejected' } });

    const result = await promise;
    expect(result.item.status).toBe('rejected');
  });

  it('allowedStatusTransitions mirrors backend rules and never offers self or flow-owned statuses', () => {
    expect(allowedStatusTransitions('pending')).toEqual(['accepted', 'rejected']);
    expect(allowedStatusTransitions('accepted')).toEqual(['rejected']);
    expect(allowedStatusTransitions('rejected')).toEqual(['accepted']);
    expect(allowedStatusTransitions('awaiting_client_confirmation')).toEqual([]);
    expect(allowedStatusTransitions('completed')).toEqual([]);
    expect(allowedStatusTransitions('cancelled')).toEqual([]);
    expect(allowedStatusTransitions(null)).toEqual([]);

    const settable = new Set(['pending', 'accepted', 'rejected']);
    for (const st of REQUEST_STATUSES) {
      for (const next of allowedStatusTransitions(st)) {
        expect(settable.has(next)).toBe(true);
        expect(next).not.toBe(st);
      }
    }
  });
});
