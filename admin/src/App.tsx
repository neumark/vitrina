// Hosted entry; a reviewed host grant owns the connection ([VIT-45](../../tickets/VIT-45.md)).
import React from 'react';
import { invoke } from '@immediately-run/sdk';
import { Wizard } from './Wizard';

export default function App() {
  return <Wizard request={envelope => invoke('vitrina:admin', envelope)} />;
}
