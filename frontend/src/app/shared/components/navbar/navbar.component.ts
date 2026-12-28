import { AfterViewInit, Component, ElementRef, HostListener, OnDestroy, signal } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { estActive } from '../../../core/guards/fonctionnalite.guard';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { AuthService } from '../../../core/services/auth.service';
import { CoachService } from '../../../core/services/coach.service';
import { LangService } from '../../../core/services/lang.service';
import { MotivationService } from '../../../core/services/motivation.service';

gsap.registerPlugin(ScrollTrigger);

@Component({
  selector: 'app-navbar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, TranslatePipe],
  templateUrl: './navbar.component.html',
  styleUrls: ['./navbar.component.css'],
})
export class NavbarComponent implements AfterViewInit, OnDestroy {
  /** Sections masquées selon environment.fonctionnalites. */
  readonly estActive = estActive;

  private scrollTrigger?: ScrollTrigger;
  private observateur?: ResizeObserver;

  menuOuvert = signal(false);

  constructor(
    public auth: AuthService,
    public lang: LangService,
    public coach: CoachService,
    private motivation: MotivationService,
    private hote: ElementRef<HTMLElement>,
  ) {}

  allerVersDecouvrir(event: Event): void {
    event.preventDefault();
    this.fermerMenu();
    this.motivation.declencher(['/decouvrir']);
  }

  allerVersProgrammes(event: Event): void {
    event.preventDefault();
    this.fermerMenu();
    this.motivation.declencher(['/programmes']);
  }

  ngAfterViewInit(): void {
    // Largeur de fenêtre, langue ou connexion : tout ce qui change la place prise par le menu.
    this.observateur = new ResizeObserver(() => this.ajusterMenu());
    for (const selecteur of ['.navbar-inner', '.menu-pilule', '.actions']) {
      this.observateur.observe(this.hote.nativeElement.querySelector(selecteur)!);
    }

    gsap.from('.navbar', { opacity: 0, y: -20, duration: 0.5, ease: 'power2.out' });

    this.scrollTrigger = ScrollTrigger.create({
      start: 60,
      onUpdate: (self) => {
        gsap.to('.navbar-inner', {
          paddingTop: self.progress > 0 ? 14 : 24,
          paddingBottom: self.progress > 0 ? 14 : 24,
          duration: 0.25,
          ease: 'power2.out',
          overwrite: true,
        });
      },
    });
  }

  ngOnDestroy(): void {
    this.scrollTrigger?.kill();
    this.observateur?.disconnect();
  }

  deconnexion(): void {
    this.auth.deconnexion();
  }

  basculerMenu(): void {
    this.menuOuvert.set(!this.menuOuvert());
    this.animerMenuMobile();
  }

  fermerMenu(): void {
    if (!this.menuOuvert()) return;
    this.menuOuvert.set(false);
    this.animerMenuMobile();
  }

  @HostListener('document:keydown.escape')
  onEchap(): void {
    this.fermerMenu();
  }

  /** Garde la présentation la plus large qui tient sans déborder. */
  private ajusterMenu(): void {
    const element = (selecteur: string) => this.hote.nativeElement.querySelector<HTMLElement>(selecteur)!;
    const navbar = element('.navbar');
    const inner = element('.navbar-inner');
    const deborde = () =>
      element('.actions').getBoundingClientRect().right >
      inner.getBoundingClientRect().right - parseFloat(getComputedStyle(inner).paddingRight) + 1;

    navbar.classList.remove('serre', 'compact');
    if (window.innerWidth <= 1024) return; // burger déjà imposé par le CSS
    // Sans transitions, sinon on mesurerait des tailles intermédiaires.
    navbar.classList.add('mesure');
    if (deborde()) navbar.classList.add('serre');
    if (deborde()) navbar.classList.add('compact');
    void navbar.offsetWidth; // applique les tailles finales avant de réactiver les transitions
    navbar.classList.remove('mesure');
  }

  /** Le volet s'ouvre vers le bas avec un effet de rebond à l'atterrissage. */
  private animerMenuMobile(): void {
    setTimeout(() => {
      const panneau = document.querySelector<HTMLElement>('.menu-mobile');
      if (!panneau) return;

      gsap.killTweensOf(panneau);

      if (this.menuOuvert()) {
        panneau.style.height = 'auto';
        const hauteurCible = panneau.scrollHeight;
        gsap.fromTo(
          panneau,
          { height: 0 },
          {
            height: hauteurCible,
            duration: 0.9,
            ease: 'bounce.out',
            onComplete: () => {
              panneau.style.height = 'auto';
            },
          },
        );
      } else {
        gsap.to(panneau, { height: 0, duration: 0.25, ease: 'power2.in' });
      }
    }, 0);
  }
}
