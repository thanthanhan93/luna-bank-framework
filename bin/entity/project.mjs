// Project entity: the one owner of the project-name format (work/<p>/, knowledge/<p>/, --project <p>).
export const isProjectName = name => /^\w[\w.-]*$/.test(name);
