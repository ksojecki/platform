import { useQueryClient } from '@tanstack/react-query';
import { type ComponentType } from 'react';
import { describe, expect, it } from 'vitest';
import { renderApp } from './server';

const queryClients: ReturnType<typeof useQueryClient>[] = [];

function QueryClientProbe() {
  queryClients.push(useQueryClient());
  return null;
}

describe('renderApp', () => {
  it('creates a query client for each server render', () => {
    queryClients.length = 0;

    renderApp('/', QueryClientProbe as ComponentType);
    const firstClient = queryClients.at(-1);
    renderApp('/', QueryClientProbe as ComponentType);

    expect(queryClients.at(-1)).not.toBe(firstClient);
  });
});
