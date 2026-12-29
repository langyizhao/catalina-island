import type { IVehicleController, VehicleDescriptor, VehicleId } from './types.ts';

/**
 * Multi-domain vehicle registry (land / sea / air).
 * Golf Cart is playable in v1; Boat and Helicopter descriptors are pre-wired
 * to real Avalon Harbor docks and Pebbly Beach Heliport for future expansion.
 */
export class VehicleManager {
  private readonly descriptors = new Map<VehicleId, VehicleDescriptor>();
  private readonly controllers = new Map<VehicleId, IVehicleController>();
  private activeId: VehicleId;

  constructor(initialController: IVehicleController) {
    this.registerController(initialController);
    this.activeId = initialController.id;

    this.registerPlannedVehicle({
      id: 'boat',
      name: 'Harbor Boat',
      domain: 'sea',
      available: false,
      statusTag: 'Coming in v2',
      plannedHub: 'Green Pleasure Pier & Cabrillo Mole',
      description: 'Explore Avalon Bay, Descanso Cove, Lovers Cove, and the 54-mile Catalina coastline by sea.',
    });

    this.registerPlannedVehicle({
      id: 'helicopter',
      name: 'Island Helicopter',
      domain: 'air',
      available: false,
      statusTag: 'Coming in v2',
      plannedHub: 'Pebbly Beach Heliport & Airport in the Sky',
      description: 'Lift off from Pebbly Beach Heliport for panoramic aerial flights across Catalina’s ridges and Two Harbors.',
    });
  }

  registerController(controller: IVehicleController): void {
    this.controllers.set(controller.id, controller);
    this.descriptors.set(controller.id, {
      id: controller.id,
      name: controller.name,
      domain: controller.domain,
      available: controller.available,
      statusTag: controller.statusTag,
      plannedHub: controller.plannedHub,
      description: controller.description,
    });
  }

  registerPlannedVehicle(descriptor: VehicleDescriptor): void {
    this.descriptors.set(descriptor.id, descriptor);
  }

  listAll(): VehicleDescriptor[] {
    return Array.from(this.descriptors.values());
  }

  getDescriptor(id: VehicleId): VehicleDescriptor | undefined {
    return this.descriptors.get(id);
  }

  getActive(): IVehicleController {
    return this.controllers.get(this.activeId)!;
  }

  switchTo(id: VehicleId): { switched: boolean; descriptor: VehicleDescriptor } {
    const desc = this.descriptors.get(id);
    if (!desc) {
      return { switched: false, descriptor: this.descriptors.get(this.activeId)! };
    }
    const ctrl = this.controllers.get(id);
    if (ctrl && ctrl.available) {
      this.activeId = id;
      return { switched: true, descriptor: desc };
    }
    return { switched: false, descriptor: desc };
  }
}
