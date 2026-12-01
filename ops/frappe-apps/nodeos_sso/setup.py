from setuptools import setup, find_packages

setup(
    name="nodeos_sso",
    version="1.0.0",
    description="Ouverture de session pour une identite deja verifiee par NODE OS",
    author="NODE OS",
    author_email="contact@node-os.fr",
    packages=find_packages(),
    zip_safe=False,
    include_package_data=True,
    install_requires=[],
)
