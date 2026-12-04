// An application form built with Vue 3 + Element Plus (el-input, el-select filterable / multiple, el-date-picker,
// el-radio-group with radios and radio buttons, el-checkbox-group, el-input-number) — Vue's v-model, not React state.
// Every field reports Vue's own model to window.__model. Rebuild: see test/widgets-src/libs/build.mjs
import { createApp, reactive, watch } from 'vue';
import ElementPlus from 'element-plus';
import 'element-plus/dist/index.css';

window.__model = {};
createApp({
  template: `
  <el-form label-position="top" style="max-width: 640px; margin: 24px auto; font-family: system-ui" @submit.prevent>
    <h1>Data Engineering Intern</h1>
    <p>Qilin Technologies · Seattle, WA</p>
    <el-form-item label="First name" required><el-input v-model="m.first" /></el-form-item>
    <el-form-item label="Last name" required><el-input v-model="m.last" /></el-form-item>
    <el-form-item label="Email address"><el-input v-model="m.email" /></el-form-item>
    <el-form-item label="School"><el-select v-model="m.school" filterable placeholder="Select"><el-option v-for="s in schools" :key="s" :label="s" :value="s" /></el-select></el-form-item>
    <el-form-item label="Degree"><el-select v-model="m.degree" placeholder="Select"><el-option v-for="s in degrees" :key="s" :label="s" :value="s" /></el-select></el-form-item>
    <el-form-item label="Which of these tools are you comfortable with?"><el-select v-model="m.tools" multiple placeholder="Select all that apply"><el-option v-for="s in tools" :key="s" :label="s" :value="s" /></el-select></el-form-item>
    <el-form-item label="Expected graduation date"><el-date-picker v-model="m.grad" type="month" placeholder="Pick a month" value-format="YYYY-MM" /></el-form-item>
    <el-form-item label="Available start date"><el-date-picker v-model="m.start" type="date" placeholder="Pick a day" value-format="YYYY-MM-DD" /></el-form-item>
    <el-form-item label="Are you legally authorized to work in the United States?"><el-radio-group v-model="m.auth"><el-radio value="Yes">Yes</el-radio><el-radio value="No">No</el-radio></el-radio-group></el-form-item>
    <el-form-item label="Will you now or in the future require visa sponsorship?"><el-radio-group v-model="m.sponsor"><el-radio-button value="Yes">Yes</el-radio-button><el-radio-button value="No">No</el-radio-button></el-radio-group></el-form-item>
    <el-form-item label="Which programming languages have you used?"><el-checkbox-group v-model="m.langs"><el-checkbox v-for="l in langs" :key="l" :value="l">{{ l }}</el-checkbox></el-checkbox-group></el-form-item>
    <el-form-item label="Cumulative GPA"><el-input-number v-model="m.gpa" :precision="2" :step="0.1" :min="0" :max="4" /></el-form-item>
    <el-form-item><el-checkbox v-model="m.agree">I confirm that the information above is accurate</el-checkbox></el-form-item>
    <el-button type="primary" id="submitBtn" @click="submitted">Submit</el-button>
  </el-form>`,
  setup() {
    const m = reactive({ first: '', last: '', email: '', school: '', degree: '', tools: [], grad: '', start: '', auth: '', sponsor: '', langs: [], gpa: undefined, agree: false });
    watch(m, v => { window.__model = JSON.parse(JSON.stringify(v)); }, { deep: true });
    return {
      m, submitted: () => { window.__submitted = true; },
      schools: ['Boston University', 'Columbia University', 'Harvard University', 'Northeastern University', 'University of Washington', 'Yale University'],
      degrees: ['High School', "Associate's", "Bachelor's", "Master's", 'Doctorate'],
      tools: ['Excel', 'Python', 'SQL', 'Spark', 'Tableau', 'Terraform'],
      langs: ['Python', 'Java', 'Rust', 'Go']
    };
  }
}).use(ElementPlus).mount('#root');
