/* The parts of Web Bluetooth this page uses. TypeScript's DOM library has none. */

export interface GattCharacteristic extends EventTarget {
  readonly value?: DataView | null;
  readonly properties?: { write?: boolean, writeWithoutResponse?: boolean };
  readValue (): Promise<DataView>;
  writeValueWithoutResponse? (value: BufferSource): Promise<void>;
  writeValueWithResponse? (value: BufferSource): Promise<void>;
  startNotifications? (): Promise<unknown>;
}

export interface GattService {
  getCharacteristic (uuid: string): Promise<GattCharacteristic>;
}

export interface GattServer {
  readonly connected?: boolean;
  connect (): Promise<GattServer>;
  disconnect (): void;
  getPrimaryService (uuid: string): Promise<GattService>;
}

export interface BleDevice extends EventTarget {
  readonly id: string;
  readonly name?: string | null;
  readonly gatt?: GattServer;
  watchAdvertisements? (options?: { signal?: AbortSignal }): Promise<void>;
}

/** The `advertisementreceived` event, as far as this page reads it. */
export interface BleAdvertisementEvent extends Event {
  readonly device: BleDevice;
  readonly name?: string | null;
  readonly manufacturerData?: Map<number, DataView>;
}

export interface WebBluetooth extends EventTarget {
  requestDevice (options: unknown): Promise<BleDevice>;
  getAvailability? (): Promise<boolean>;
  getDevices? (): Promise<BleDevice[]>;
}
