// An application form built with Vue 3 + Vuetify 3 (v-text-field, v-select, v-autocomplete, multiple v-select with
// chips, v-radio-group, v-checkbox, v-textarea): Material-style Vue widgets whose menus live in an overlay layer.
// Every field reports Vue's own model to window.__model. Rebuild: see test/widgets-src/libs/build.mjs
import { createApp, reactive, watch } from 'vue';
import { createVuetify } from 'vuetify';
import * as components from 'vuetify/components';
import * as directives from 'vuetify/directives';
import 'vuetify/styles';

window.__model = {};
createApp({
  template: `
  <v-app><v-main><v-container style="max-width: 680px">
    <h1>Product Analyst Intern</h1>
    <p>Bluefin Health · Boston, MA</p>
    <v-form @submit.prevent>
      <v-text-field label="Full legal name" v-model="m.name" />
      <v-text-field label="Phone number" v-model="m.phone" />
      <v-select label="Graduation year" :items="['2026', '2027', '2028', '2029', '2030']" v-model="m.gradyear" />
      <v-autocomplete label="University" :items="schools" v-model="m.school" />
      <v-select label="Which tools are you proficient in?" :items="['Excel', 'Python', 'SQL', 'Tableau', 'Power BI', 'Looker']" v-model="m.tools" multiple chips />
      <v-radio-group label="Are you legally authorized to work in the United States?" v-model="m.auth"><v-radio label="Yes" value="Yes" /><v-radio label="No" value="No" /></v-radio-group>
      <v-checkbox label="I am open to relocating for this internship" v-model="m.relocate" />
      <v-textarea label="Why are you interested in Bluefin Health?" v-model="m.why" />
      <v-btn color="primary" id="submitBtn" @click="submitted">Submit application</v-btn>
    </v-form>
  </v-container></v-main></v-app>`,
  setup() {
    const m = reactive({ name: '', phone: '', gradyear: null, school: null, tools: [], auth: null, relocate: false, why: '' });
    watch(m, v => { window.__model = JSON.parse(JSON.stringify(v)); }, { deep: true });
    return { m, submitted: () => { window.__submitted = true; }, schools: ['Boston College', 'Boston University', 'Harvard University', 'Northeastern University', 'Tufts University', 'Wellesley College'] };
  }
}).use(createVuetify({ components, directives })).mount('#root');
