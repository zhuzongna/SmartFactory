import { ApplicationConfig, provideZoneChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { ActivatedRouteSnapshot, BaseRouteReuseStrategy, RouteReuseStrategy, provideRouter } from '@angular/router';
import { routes } from './app.routes';

// Recreate the page to discard the previous plant’s inputs, results and polling timer.
class PlantRouteReuseStrategy extends BaseRouteReuseStrategy {
  override shouldReuseRoute(future: ActivatedRouteSnapshot, current: ActivatedRouteSnapshot): boolean {
    return super.shouldReuseRoute(future, current) &&
      future.queryParamMap.get('plant') === current.queryParamMap.get('plant');
  }
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideHttpClient(),
    provideRouter(routes),
    { provide: RouteReuseStrategy, useClass: PlantRouteReuseStrategy }
  ]
};
