// An application form built with Angular 20 + Angular Material (mat-form-field / matInput, mat-select single and
// multiple, mat-autocomplete, mat-datepicker, mat-radio-group, mat-checkbox), compiled just-in-time in the page: the
// framework Jobvite, SmartRecruiters and many enterprise portals are built on. Every control reports Angular's reactive
// form value to window.__model. Rebuild: see build.mjs
import '@angular/compiler';
import 'zone.js';
import '@angular/material/prebuilt-themes/azure-blue.css';
import { Component, inject } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatRadioModule } from '@angular/material/radio';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatButtonModule } from '@angular/material/button';

(window as any).__model = {};
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [ReactiveFormsModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatAutocompleteModule, MatDatepickerModule, MatRadioModule, MatCheckboxModule, MatButtonModule],
  template: `
  <form [formGroup]="f" class="app" (ngSubmit)="submit()">
    <h1>Software Engineering Intern, Summer 2027</h1>
    <p>Harbor Systems · Boston, MA</p>
    <mat-form-field appearance="outline"><mat-label>First name</mat-label><input matInput formControlName="first" required></mat-form-field>
    <mat-form-field appearance="outline"><mat-label>Last name</mat-label><input matInput formControlName="last" required></mat-form-field>
    <mat-form-field appearance="outline"><mat-label>Email</mat-label><input matInput type="email" formControlName="email"></mat-form-field>
    <mat-form-field appearance="outline"><mat-label>Phone</mat-label><input matInput type="tel" formControlName="phone"></mat-form-field>
    <mat-form-field appearance="outline"><mat-label>University</mat-label>
      <input matInput formControlName="school" [matAutocomplete]="auto">
      <mat-autocomplete #auto="matAutocomplete">@for (s of schools(); track s) {<mat-option [value]="s">{{ s }}</mat-option>}</mat-autocomplete></mat-form-field>
    <mat-form-field appearance="outline"><mat-label>Degree</mat-label>
      <mat-select formControlName="degree">@for (d of degrees; track d) {<mat-option [value]="d">{{ d }}</mat-option>}</mat-select></mat-form-field>
    <mat-form-field appearance="outline"><mat-label>Graduation year</mat-label>
      <mat-select formControlName="gradyear">@for (y of years; track y) {<mat-option [value]="y">{{ y }}</mat-option>}</mat-select></mat-form-field>
    <mat-form-field appearance="outline"><mat-label>Programming languages you have used</mat-label>
      <mat-select formControlName="langs" multiple>@for (l of langs; track l) {<mat-option [value]="l">{{ l }}</mat-option>}</mat-select></mat-form-field>
    <mat-form-field appearance="outline"><mat-label>Earliest start date</mat-label>
      <input matInput [matDatepicker]="picker" formControlName="start"><mat-hint>MM/DD/YYYY</mat-hint>
      <mat-datepicker-toggle matIconSuffix [for]="picker"></mat-datepicker-toggle><mat-datepicker #picker></mat-datepicker></mat-form-field>
    <div class="q"><label id="auth-l">Are you legally authorized to work in the United States?</label>
      <mat-radio-group formControlName="auth" aria-labelledby="auth-l"><mat-radio-button value="Yes">Yes</mat-radio-button><mat-radio-button value="No">No</mat-radio-button></mat-radio-group></div>
    <div class="q"><label id="sp-l">Will you now or in the future require sponsorship for employment visa status?</label>
      <mat-radio-group formControlName="sponsor" aria-labelledby="sp-l"><mat-radio-button value="Yes">Yes</mat-radio-button><mat-radio-button value="No">No</mat-radio-button></mat-radio-group></div>
    <mat-checkbox formControlName="relocate">I am willing to relocate for this internship</mat-checkbox>
    <mat-form-field appearance="outline" class="wide"><mat-label>Why Harbor Systems?</mat-label><textarea matInput formControlName="why" rows="4"></textarea></mat-form-field>
    <button mat-flat-button type="submit" id="submitBtn">Submit application</button>
  </form>`
})
class App {
  private fb = inject(FormBuilder);
  f = this.fb.group({ first: [''], last: [''], email: [''], phone: [''], school: [''], degree: [''], gradyear: [''], langs: [[] as string[]], start: [null as Date | null], auth: [''], sponsor: [''], relocate: [false], why: [''] });
  allSchools = ['Boston College', 'Boston University', 'Harvard University', 'Northeastern University', 'Tufts University', 'Wellesley College'];
  degrees = ['High School Diploma', "Associate's Degree", "Bachelor's Degree", "Master's Degree", 'PhD'];
  years = ['2026', '2027', '2028', '2029', '2030'];
  langs = ['C++', 'Go', 'Java', 'Python', 'Rust', 'TypeScript'];
  schools() { const q = String(this.f.value.school || '').toLowerCase(); return this.allSchools.filter(s => s.toLowerCase().includes(q)); }
  constructor() { this.f.valueChanges.subscribe(v => { (window as any).__model = { ...v, start: v.start ? iso(v.start as Date) : null }; }); }
  submit() { (window as any).__submitted = true; }
}
bootstrapApplication(App, { providers: [provideNativeDateAdapter(), provideNoopAnimations()] }).catch(e => console.error(e));
